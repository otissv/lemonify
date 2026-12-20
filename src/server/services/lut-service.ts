import path from 'node:path'
import type { Readable } from 'node:stream'
import sharp from 'sharp'

import { parseCube, writeCube } from '@/features/luts/cube-file'
import { lutFromHald, lutToHald } from '@/features/luts/hald'
import { LutFormat } from '@/features/luts/lut-export'
import { LutFileError, decodeLut, encodeLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'
import type { LutSummary } from '@/features/luts/lut.schema'
import { categoriesOf } from '@/features/luts/standard-catalogue'
import type {
  LutCategory,
  LutSource,
  StandardCatalogue,
} from '@/features/luts/standard-catalogue'

import type { DocumentDao } from '../dao/document-dao.ts'
import { MISSING_LUT_MESSAGE, canUseLut } from '../dao/lut-dao.ts'
import type { LutDao, LutRecord, LutShelf } from '../dao/lut-dao.ts'
import type { WorkflowDao } from '../dao/workflow-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock, IdGenerator } from '../domain/clock.ts'
import {
  ConflictError,
  ErrorKind,
  LimitError,
  NotFoundError,
  ValidationError,
  isAppError,
} from '../errors.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import { LutPreview } from '../tools/lut-preview.ts'
import type { SourceStore } from '../tools/source-store.ts'
import { cleanFileName } from './source-service.ts'
import { namedUsers } from './used-items.ts'
import type { ItemUser } from './used-items.ts'

/** How many standard LUTs one page of the Library page's list holds. */
export const STANDARD_LUT_PAGE = 48
/** The largest LUT file that is read: a cube of 129 points a side is under 60 MB. */
export const MAX_LUT_FILE_BYTES = 64 * 1024 * 1024
/** The most LUTs one request may delete. */
export const MAX_LUTS_PER_DELETE = 1000
/** The side of the largest Hald image, level 11, squared. */
const MAX_HALD_PIXELS = 1331 * 1331
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const NOT_TEXT = 'A LUT file is a cube text file or a Hald PNG image.'
const BAD_PNG = 'The PNG image could not be read.'
const KEEPS_STANDARD = 'Standard LUTs cannot be deleted.'
const NOTHING_TO_DELETE = 'Choose at least one LUT to delete.'
const TOO_MANY_TO_DELETE = `Delete at most ${MAX_LUTS_PER_DELETE} LUTs at once.`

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
  /** The picture each LUT is previewed on. */
  previewSample: string
  /** The standard LUTs' categories and sources. */
  catalogue: StandardCatalogue
}

export type OpenedLut = {
  stream: Readable
  name: string
  bytes: number
}

/** A LUT written out as a file to save. */
export type LutFile = {
  fileName: string
  mediaType: string
  bytes: Buffer
}

/** Why one LUT of a delete was not deleted. */
export type RefusedLut = {
  id: string
  kind: typeof ErrorKind.NotFound | typeof ErrorKind.Conflict
  reason: string
}

export type DeletedLuts = { deleted: string[]; refused: RefusedLut[] }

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
    throw new ValidationError(error.message, { cause: error })
  }
}

/** The name a LUT is listed by: its file's name without the extension. */
function lutName(fileName: string): string {
  return path.parse(cleanFileName(fileName)).name
}

function refusalOf(id: string, error: unknown): RefusedLut {
  if (
    isAppError(error) &&
    (error.kind === ErrorKind.NotFound || error.kind === ErrorKind.Conflict)
  ) {
    return { id, kind: error.kind, reason: error.message }
  }
  throw error
}

function inUseMessage(users: ReadonlyArray<ItemUser>): string {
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
  readonly #preview: LutPreview

  constructor(deps: LutServiceDependencies) {
    this.#deps = deps
    this.#preview = new LutPreview(deps.previewSample)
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

  list(actor: Actor): Promise<LutRecord[]> {
    return this.#deps.luts.listByOwner(actor.userId)
  }

  /** The standard LUTs, the same for every User, by category and name; only those of a category or subcategory when asked. */
  async standard(shelf: Partial<LutShelf> = {}): Promise<LutRecord[]> {
    this.#checkShelf(shelf)
    const { category, subcategory } = shelf
    const found: LutRecord[] = []
    for (const lut of await this.#deps.luts.listStandard()) {
      if (category !== undefined && lut.category !== category) continue
      if (subcategory !== undefined && lut.subcategory !== subcategory) continue
      found.push(lut)
    }
    return found
  }

  /** The categories and subcategories the standard LUTs are filed under. */
  categories(): LutCategory[] {
    return categoriesOf(this.#deps.catalogue)
  }

  /** One page of a shelf of standard LUTs, and the name the next starts after. */
  async standardPage(
    shelf: LutShelf,
    after?: string,
  ): Promise<{ luts: LutRecord[]; next: string | null }> {
    this.#checkShelf(shelf)
    const found = await this.#deps.luts.listStandardPage(
      shelf,
      after,
      STANDARD_LUT_PAGE + 1,
    )
    const luts = found.slice(0, STANDARD_LUT_PAGE)
    const last = found.length > luts.length ? luts.at(-1) : undefined
    return { luts, next: last?.name ?? null }
  }

  async get(actor: Actor, id: string): Promise<LutRecord> {
    const lut = await this.#deps.luts.findById(id)
    if (!canUseLut(lut, actor.userId)) {
      throw new NotFoundError(MISSING_LUT_MESSAGE)
    }
    return lut
  }

  /** The stored LUT, as the browser engines read it. */
  async open(actor: Actor, id: string): Promise<OpenedLut> {
    const lut = await this.get(actor, id)
    return {
      stream: this.#deps.store.open(lut.contentHash),
      name: lut.name,
      bytes: lut.bytes,
    }
  }

  async load(actor: Actor, id: string): Promise<Lut> {
    const { stream, bytes } = await this.open(actor, id)
    return decodeLut(await readAll(stream, bytes))
  }

  /** The preview picture through the LUT, as the Library page shows it. */
  async preview(actor: Actor, id: string): Promise<Buffer> {
    return this.#preview.render(await this.load(actor, id))
  }

  /** The LUT as a cube file or Hald PNG (LUT decision 3). */
  async file(actor: Actor, id: string, format: LutFormat): Promise<LutFile> {
    const { name, ownerId } = await this.get(actor, id)
    const lut = await this.load(actor, id)
    if (format === LutFormat.Hald) {
      const bytes = await haldFile(lut)
      return { fileName: `${name}.png`, mediaType: 'image/png', bytes }
    }
    const comments = ownerId === null ? this.#creditOf(id) : []
    const bytes = Buffer.from(writeCube(lut, name, comments), 'utf8')
    return { fileName: `${name}.cube`, mediaType: 'text/plain', bytes }
  }

  /** The User's documents and workflows that use the LUT now. */
  async usage(actor: Actor, id: string): Promise<ItemUser[]> {
    await this.get(actor, id)
    return this.#usersOf(actor.userId, id)
  }

  /** Forgets a LUT nothing uses, naming what uses it otherwise; its file goes with the next sweep. */
  async delete(actor: Actor, id: string): Promise<void> {
    await this.#delete(actor, id)
    this.#changed(actor)
  }

  /** Deletes each LUT, as `delete` does, and says why each one it could not delete was refused. */
  async deleteMany(
    actor: Actor,
    ids: ReadonlyArray<string>,
  ): Promise<DeletedLuts> {
    const unique = [...new Set(ids)]
    if (unique.length === 0) throw new ValidationError(NOTHING_TO_DELETE)
    if (unique.length > MAX_LUTS_PER_DELETE) {
      throw new ValidationError(TOO_MANY_TO_DELETE)
    }
    const result: DeletedLuts = { deleted: [], refused: [] }
    try {
      for (const id of unique) {
        try {
          await this.#delete(actor, id)
          result.deleted.push(id)
        } catch (error) {
          result.refused.push(refusalOf(id, error))
        }
      }
    } finally {
      if (result.deleted.length > 0) this.#changed(actor)
    }
    return result
  }

  /** Removes stored files no LUT points at and that are older than the grace period. */
  async sweepOrphans(graceMs: number): Promise<number> {
    const { store, luts, clock } = this.#deps
    const nowMs = clock.now().getTime()
    await store.removeStaleUploads(graceMs, nowMs)
    let removed = 0
    for (const { contentHash, modifiedMs } of await store.list()) {
      if (nowMs - modifiedMs <= graceMs) continue
      if ((await luts.countByHash(contentHash)) > 0) continue
      await store.remove(contentHash)
      removed += 1
    }
    return removed
  }

  #checkShelf({ category, subcategory }: Partial<LutShelf>): void {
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

  /** The check names what uses the LUT; the database has the last word, so a late user is read again to name it. */
  async #delete(actor: Actor, id: string): Promise<void> {
    const { ownerId } = await this.get(actor, id)
    if (ownerId === null) throw new ConflictError(KEEPS_STANDARD)
    const users = await this.#usersOf(actor.userId, id)
    if (users.length > 0) throw new ConflictError(inUseMessage(users))
    try {
      await this.#deps.luts.delete(id)
    } catch (error) {
      if (!(isAppError(error) && error.kind === ErrorKind.Conflict)) throw error
      const late = await this.#usersOf(actor.userId, id)
      if (late.length === 0) throw error
      throw new ConflictError(inUseMessage(late), { cause: error })
    }
  }

  async #usersOf(ownerId: string, id: string): Promise<ItemUser[]> {
    const users: ItemUser[] = []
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
