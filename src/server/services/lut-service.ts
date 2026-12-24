import path from 'node:path'
import { Readable } from 'node:stream'
import sharp from 'sharp'
import type { z } from 'zod'

import type { ListQuery } from '@/features/lists/list-query'
import {
  MAX_REFUSALS_SHOWN,
  lookUpQuerySchema,
} from '@/features/lists/selection'
import { LutRefusedBecause } from '@/features/luts/deleted-luts'
import type { DeletedLuts, RefusedLut } from '@/features/luts/deleted-luts'

import { parseCube, writeCube } from '@/features/luts/cube-file'
import { lutFromHald, lutToHald } from '@/features/luts/hald'
import { LutFormat } from '@/features/luts/lut-export'
import { LutFileError, decodeLut, encodeLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'
import {
  lutFileQuerySchema,
  lutListQuerySchema,
  lutSelectionSchema,
  standardLutListQuerySchema,
} from '@/features/luts/lut-requests'
import type {
  LutSort,
  StandardLutListQuery,
} from '@/features/luts/lut-requests'
import type { LutPage, LutSummary } from '@/features/luts/lut.schema'
import { categoriesOf } from '@/features/luts/standard-catalogue'
import type {
  LutCategory,
  LutSource,
  StandardCatalogue,
} from '@/features/luts/standard-catalogue'

import type { DocumentDao } from '../dao/document-dao.ts'
import {
  LUT_IN_USE_MESSAGE,
  MISSING_LUT_MESSAGE,
  canUseLut,
} from '../dao/lut-dao.ts'
import type { LutDao, LutOrder, LutRecord, LutsAsked } from '../dao/lut-dao.ts'
import type { WorkflowDao } from '../dao/workflow-dao.ts'
import type { ActivityRecorder } from '../domain/activity-recorder.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock, IdGenerator } from '../domain/clock.ts'
import { LimitError, NotFoundError, ValidationError } from '../errors.ts'
import { guardLutUpload } from '../http/upload-guard.ts'
import type { ReceivedUpload } from '../http/upload-guard.ts'
import { pageOf } from '../lists/page.ts'
import { selectedIds, wordsOf } from '../lists/selected.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import type { SourceStore } from '../tools/source-store.ts'
import { checkedInput } from './checked-input.ts'
import { recordDeletion } from './deletion-activity.ts'
import { cleanFileName } from './source-service.ts'
import { namedUsers } from './used-items.ts'
import type { NamedItem } from '@/features/pipeline/named-item'

/** The largest LUT file that is read: a cube of 129 points a side is under 60 MB. */
export const MAX_LUT_FILE_BYTES = 64 * 1024 * 1024
/** The side of the largest Hald image, level 11, squared. */
const MAX_HALD_PIXELS = 1331 * 1331
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const NOT_TEXT = 'A LUT file is a cube text file or a Hald PNG image.'
const BAD_PNG = 'The PNG image could not be read.'
const KEEPS_STANDARD = 'Standard LUTs cannot be deleted.'
const NOTHING_TO_DELETE = 'Choose at least one LUT to delete.'
const BAD_LIST = 'That is not a way to list LUTs.'
const BAD_IDS = 'Ask for 1 to 100 LUTs by id.'
const BAD_FORMAT = 'A LUT is written as cube or hald.'
/** How many LUTs one statement deletes. */
const DELETE_BATCH = 500
const STORED_MEDIA_TYPE = 'application/octet-stream'

const ORDERS: Readonly<
  Record<LutSort, { order: LutOrder; descending: boolean }>
> = {
  newest: { order: 'createdAt', descending: true },
  oldest: { order: 'createdAt', descending: false },
  name: { order: 'name', descending: false },
}

export type LutServiceDependencies = {
  luts: LutDao
  documents: DocumentDao
  workflows: WorkflowDao
  store: SourceStore
  clock: Clock
  ids: IdGenerator
  maxUploadBytes: number
  /** Tells the User's open tabs that their LUTs changed. */
  changes: ChangePublisher
  /** Remembers when many were deleted at once. */
  activity: ActivityRecorder
  /** The standard LUTs' categories and sources. */
  catalogue: StandardCatalogue
}

/** A LUT as a file: as it is kept, or written out in a format to save. */
export type LutFile = {
  fileName: string
  mediaType: string
  bytes: number
  stream: Readable
  /** Whether it is the LUT as it is kept, which never changes. */
  isStored: boolean
}

export function toLutSummary(lut: LutRecord): LutSummary {
  const { id, name, category, subcategory, description } = lut
  const { dimension, size, bytes, createdAt } = lut
  return {
    id,
    name,
    category,
    subcategory,
    description,
    dimension,
    size,
    bytes,
    createdAt,
  }
}

/** Written into the cube file of a standard LUT, whose licence requires the credit. */
function creditComments(source: LutSource): string[] {
  const comments = [
    `Based on a LUT by ${source.author} (${source.source})`,
    `Licensed under ${source.licence} (${source.licenceUrl})`,
  ]
  if (source.changes !== undefined) comments.push(`Changed: ${source.changes}`)
  return comments
}

function choices(items: ReadonlyArray<{ id: string }>): string {
  return [...new Set(items.map(({ id }) => id))].join(', ')
}

async function readAll(
  body: AsyncIterable<Uint8Array>,
  maxBytes: number,
): Promise<Buffer> {
  const parts: Uint8Array[] = []
  let bytes = 0
  for await (const chunk of body) {
    bytes += chunk.byteLength
    if (bytes > maxBytes) {
      const megabytes = Math.max(1, Math.floor(maxBytes / (1024 * 1024)))
      throw new LimitError(`The LUT is larger than the ${megabytes} MB limit.`)
    }
    parts.push(chunk)
  }
  return Buffer.concat(parts)
}

function isPng(bytes: Buffer): boolean {
  return PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
}

/** A Hald PNG's pixels at its own depth, looked up into a LUT. */
async function haldLut(bytes: Buffer): Promise<Lut> {
  try {
    const image = sharp(bytes, { limitInputPixels: MAX_HALD_PIXELS })
    const { depth } = await image.metadata()
    const deep = depth === 'ushort'
    const { data, info } = await image
      .toColourspace(deep ? 'rgb16' : 'srgb')
      .raw({ depth: deep ? 'ushort' : 'uchar' })
      .toBuffer({ resolveWithObject: true })
    const pixels = deep
      ? new Uint16Array(data.buffer, data.byteOffset, data.byteLength / 2)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    return lutFromHald({ ...info, data: pixels })
  } catch (error) {
    if (error instanceof LutFileError) throw error
    throw new LutFileError(BAD_PNG, { cause: error })
  }
}

function textOf(bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch (error) {
    throw new LutFileError(NOT_TEXT, { cause: error })
  }
}

/** The LUT a file holds, told apart by what is in it, not by its name. */
async function readLutFile(bytes: Buffer): Promise<Lut> {
  try {
    return isPng(bytes) ? await haldLut(bytes) : parseCube(textOf(bytes))
  } catch (error) {
    if (!(error instanceof LutFileError)) throw error
    throw new ValidationError(error.message, { cause: error })
  }
}

async function haldFile(lut: Lut): Promise<Buffer> {
  try {
    const { data, width, height } = lutToHald(lut)
    return await sharp(data, { raw: { width, height, channels: 3 } })
      .toColourspace('rgb16')
      .png()
      .toBuffer()
  } catch (error) {
    if (!(error instanceof LutFileError)) throw error
    throw new ValidationError(error.message, { cause: error, field: 'format' })
  }
}

/** The name a LUT is listed by: its file's name without the extension. */
function lutName(fileName: string): string {
  return path.parse(cleanFileName(fileName)).name
}

function inUseMessage(users: ReadonlyArray<NamedItem>): string {
  const where = users.length === 1 ? 'there' : 'those'
  return `This LUT is used by ${namedUsers(users)}. Remove it from ${where} first.`
}

/**
 * The LUTs in a User's library (LUT decision 6), and the standard LUTs that
 * every User can use (standard LUTs decision 3). A LUT is kept in one form,
 * whatever file it came from, in a file named by its content hash, and is
 * never changed.
 */
export class LutService {
  readonly #deps: LutServiceDependencies

  constructor(deps: LutServiceDependencies) {
    this.#deps = deps
  }

  /** Adds a LUT a request brought, once what the request says of it holds. */
  async receive(actor: Actor, received: ReceivedUpload): Promise<LutSummary> {
    const { body, fileName } = guardLutUpload(
      received,
      this.#deps.maxUploadBytes,
    )
    return toLutSummary(await this.import(actor, body, fileName))
  }

  /** Adds the LUT a cube file or Hald PNG holds (LUT decision 7). */
  async import(
    actor: Actor,
    body: AsyncIterable<Uint8Array>,
    fileName: string,
  ): Promise<LutRecord> {
    const limit = Math.min(this.#deps.maxUploadBytes, MAX_LUT_FILE_BYTES)
    const lut = await readLutFile(await readAll(body, limit))
    return this.add(actor, lut, lutName(fileName))
  }

  /** Keeps a checked LUT in the User's library; the same LUT already there, or among the standard ones, is returned as it is. */
  async add(actor: Actor, lut: Lut, name: string): Promise<LutRecord> {
    const { store, luts, ids, clock } = this.#deps
    const stored = encodeLut(lut)
    const staged = await store.stage(one(stored), stored.byteLength)
    try {
      const standard = await luts.findStandardByHash(staged.contentHash)
      if (standard !== null) {
        await staged.discard()
        return standard
      }
      const { lut: record, created } = await luts.insert({
        id: ids.next(),
        ownerId: actor.userId,
        category: null,
        subcategory: null,
        description: null,
        contentHash: staged.contentHash,
        name: cleanFileName(name),
        dimension: lut.dimension,
        size: lut.size,
        bytes: staged.bytes,
        createdAt: isoNow(clock),
      })
      try {
        await staged.commit()
      } catch (error) {
        if (created) await luts.delete(record.id)
        throw error
      }
      if (created) this.#changed(actor)
      return record
    } catch (error) {
      await staged.discard()
      throw error
    }
  }

  /** Which of these LUTs the person's library has already, by content hash. */
  held(actor: Actor, hashes: ReadonlyArray<string>): Promise<Set<string>> {
    return this.#deps.luts.heldHashes(actor.userId, hashes)
  }

  /** A page of the person's own LUTs. `input` is what the list takes, still to be checked. */
  async list(actor: Actor, input: unknown = {}): Promise<LutPage> {
    const query = checkedInput(lutListQuerySchema, input, BAD_LIST)
    const { order, descending } = ORDERS[query.sort]
    const asked = { ownerId: actor.userId, words: wordsOf(query.q) }
    return this.#page(query, asked, order, descending)
  }

  /** A page of the standard LUTs, the same for every User. */
  async standard(input: unknown = {}): Promise<LutPage> {
    const query = checkedInput(standardLutListQuerySchema, input, BAD_LIST)
    const { q, category, subcategory } = query
    this.#checkShelf(query)
    const asked = { ownerId: null, words: wordsOf(q), category, subcategory }
    const isDescending = query.sort === 'name_descending'
    // A cursor belongs to its shelf as it does to its search.
    const within = JSON.stringify([q, category, subcategory])
    return this.#page({ ...query, q: within }, asked, 'name', isDescending)
  }

  async #page(
    query: ListQuery,
    asked: LutsAsked,
    order: LutOrder,
    descending: boolean,
  ): Promise<LutPage> {
    const { luts } = this.#deps
    const page = await pageOf(query, {
      descending,
      find: (request) => luts.listPage(asked, order, request),
      positionOf: ({ lut, key }) => ({ key, id: lut.id }),
    })
    return {
      ...page,
      items: page.items.map(({ lut }) => toLutSummary(lut)),
      total: await luts.count(asked),
    }
  }

  /** The LUTs asked for by id, in that order; one that is not there, or someone else's, is left out. */
  async lookUp(actor: Actor, input: unknown): Promise<LutSummary[]> {
    const { ids } = checkedInput(lookUpQuerySchema, input, BAD_IDS)
    const known = await this.#byId(actor, ids)
    const found: LutSummary[] = []
    for (const id of new Set(ids)) {
      const lut = known.get(id)
      if (lut !== undefined) found.push(toLutSummary(lut))
    }
    return found
  }

  /** The categories and subcategories the standard LUTs are filed under. */
  categories(): LutCategory[] {
    return categoriesOf(this.#deps.catalogue)
  }

  async get(actor: Actor, id: string): Promise<LutRecord> {
    const lut = await this.#deps.luts.findById(id)
    if (!canUseLut(lut, actor.userId)) {
      throw new NotFoundError(MISSING_LUT_MESSAGE)
    }
    return lut
  }

  async load(actor: Actor, id: string): Promise<Lut> {
    const { contentHash, bytes } = await this.get(actor, id)
    return this.#read(contentHash, bytes)
  }

  async #read(contentHash: string, bytes: number): Promise<Lut> {
    const stream = await this.#deps.store.open(contentHash)
    return decodeLut(await readAll(stream, bytes))
  }

  /** The LUT as it is kept, which the drawing engines read, or as a cube file or Hald PNG when `input` names the format (LUT decision 3). */
  async file(actor: Actor, id: string, input: unknown = {}): Promise<LutFile> {
    const { format } = checkedInput(lutFileQuerySchema, input, BAD_FORMAT)
    const lut = await this.get(actor, id)
    const { name, contentHash, bytes } = lut
    if (format !== undefined) return this.#written(lut, format)
    return {
      fileName: `${name}.lut`,
      mediaType: STORED_MEDIA_TYPE,
      bytes,
      stream: await this.#deps.store.open(contentHash),
      isStored: true,
    }
  }

  async #written(
    { id, ownerId, name, contentHash, bytes }: LutRecord,
    format: LutFormat,
  ): Promise<LutFile> {
    const lut = await this.#read(contentHash, bytes)
    const isHald = format === LutFormat.Hald
    const credit = ownerId === null ? this.#creditOf(id) : []
    const written = isHald
      ? await haldFile(lut)
      : Buffer.from(writeCube(lut, name, credit), 'utf8')
    return {
      fileName: `${name}.${isHald ? 'png' : 'cube'}`,
      mediaType: isHald ? 'image/png' : 'text/plain',
      bytes: written.byteLength,
      stream: Readable.from([written]),
      isStored: false,
    }
  }

  /** The User's documents and workflows that use the LUT now. */
  async usage(actor: Actor, id: string): Promise<NamedItem[]> {
    await this.get(actor, id)
    return this.#usersOf(actor.userId, id)
  }

  /**
   * Forgets each chosen LUT nothing uses (see `usage`), and says why each
   * other one was left. `input` says which, by id or as all of the person's
   * own. Their files go with the next sweep.
   */
  async delete(actor: Actor, input: unknown): Promise<DeletedLuts> {
    const selection = checkedInput(lutSelectionSchema, input, NOTHING_TO_DELETE)
    const ids = await this.#chosen(actor, selection)
    const { luts } = this.#deps
    const left: string[] = []
    const deleted: string[] = []
    try {
      for (let start = 0; start < ids.length; start += DELETE_BATCH) {
        const batch = ids.slice(start, start + DELETE_BATCH)
        const gone = new Set(await luts.deleteUnused(actor.userId, batch))
        deleted.push(...gone)
        for (const id of batch) if (!gone.has(id)) left.push(id)
      }
    } finally {
      if (deleted.length > 0) this.#changed(actor)
      await recordDeletion(this.#deps.activity, actor.userId, 'lut', deleted)
    }
    const refusals = await this.#refusals(
      actor,
      left.slice(0, MAX_REFUSALS_SHOWN),
    )
    return { deleted: deleted.length, refused: left.length, refusals }
  }

  async #chosen(
    actor: Actor,
    selection: z.output<typeof lutSelectionSchema>,
  ): Promise<string[]> {
    if ('ids' in selection) return [...new Set(selection.ids)]
    const { q = '', sort } = selection
    const { order, descending } = ORDERS[sort]
    const asked = { ownerId: actor.userId, words: wordsOf(q) }
    const found = await this.#deps.luts.matching(asked, order, descending)
    return selectedIds(found, selection, 'LUTs')
  }

  async #refusals(
    actor: Actor,
    ids: ReadonlyArray<string>,
  ): Promise<RefusedLut[]> {
    const known = await this.#byId(actor, ids)
    const refusals: RefusedLut[] = []
    for (const id of ids) {
      refusals.push({ id, ...(await this.#refusalOf(actor, known.get(id))) })
    }
    return refusals
  }

  async #refusalOf(
    actor: Actor,
    lut: LutRecord | undefined,
  ): Promise<Omit<RefusedLut, 'id'>> {
    if (lut === undefined) {
      const because = LutRefusedBecause.Missing
      return { name: null, because, reason: MISSING_LUT_MESSAGE }
    }
    const { id, name, ownerId } = lut
    if (ownerId === null) {
      const because = LutRefusedBecause.Standard
      return { name, because, reason: KEEPS_STANDARD }
    }
    const users = await this.#usersOf(actor.userId, id)
    const reason = users.length === 0 ? LUT_IN_USE_MESSAGE : inUseMessage(users)
    return { name, because: LutRefusedBecause.InUse, reason }
  }

  async #byId(
    actor: Actor,
    ids: ReadonlyArray<string>,
  ): Promise<Map<string, LutRecord>> {
    const found = await this.#deps.luts.findUsable(actor.userId, ids)
    return new Map(found.map((lut) => [lut.id, lut]))
  }

  /** Removes stored files no LUT points at and that are older than the grace period. */
  async sweepOrphans(graceMs: number): Promise<number> {
    const { store, luts, clock } = this.#deps
    const nowMs = clock.now().getTime()
    await store.removeStaleUploads(graceMs, nowMs)
    let removed = 0
    for (const { contentHash, modifiedMs } of await store.list()) {
      if (nowMs - modifiedMs <= graceMs) continue
      const isUsed = async (): Promise<boolean> =>
        (await luts.countByHash(contentHash)) > 0
      if (await store.removeUnused(contentHash, isUsed)) removed += 1
    }
    return removed
  }

  #checkShelf({
    category,
    subcategory,
  }: Pick<StandardLutListQuery, 'category' | 'subcategory'>): void {
    const categories = this.categories()
    const chosen = categories.filter(
      ({ id }) => category === undefined || id === category,
    )
    if (chosen.length === 0) {
      throw new ValidationError(
        `"${category}" is not a category of standard LUTs: use one of ${choices(categories)}.`,
      )
    }
    if (subcategory === undefined) return
    const held = chosen.flatMap(({ subcategories }) => subcategories)
    if (held.some(({ id }) => id === subcategory)) return
    throw new ValidationError(
      `"${subcategory}" is not a subcategory there: use one of ${choices(held)}.`,
    )
  }

  /** The credit of a standard LUT's source; none for one the catalogue no longer lists. */
  #creditOf(id: string): string[] {
    const { luts, sources } = this.#deps.catalogue
    const entry = luts.find((lut) => lut.id === id)
    const source = entry === undefined ? undefined : sources[entry.source]
    return source === undefined ? [] : creditComments(source)
  }

  async #usersOf(ownerId: string, id: string): Promise<NamedItem[]> {
    const users: NamedItem[] = []
    for (const document of await this.#deps.documents.listByLut(id)) {
      if (document.ownerId !== ownerId) continue
      users.push({ kind: 'document', id: document.id, name: document.name })
    }
    for (const workflow of await this.#deps.workflows.listByLut(id)) {
      if (workflow.ownerId !== ownerId) continue
      users.push({ kind: 'workflow', id: workflow.id, name: workflow.name })
    }
    return users
  }

  #changed(actor: Actor): void {
    this.#deps.changes.publish(actor.userId, { type: 'luts.changed' })
  }
}

async function* one(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  yield bytes
}
