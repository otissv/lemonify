import path from 'node:path'
import type { Readable } from 'node:stream'

import type { SourceSummary } from '@/features/documents/document'
import { RefusedBecause } from '@/features/sources/deleted-images'
import type {
  DeletedImages,
  RefusedImage,
} from '@/features/sources/deleted-images'
import {
  MAX_REFUSALS_SHOWN,
  lookUpQuerySchema,
} from '@/features/lists/selection'
import {
  imageListQuerySchema,
  imageSelectionSchema,
  isDescending,
} from '@/features/sources/image-requests'
import type { ImagePage } from '@/features/sources/search-match'

import type { DocumentDao } from '../dao/document-dao.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import { SOURCE_IN_USE_MESSAGE } from '../dao/source-dao.ts'
import type { SourceDao, SourceRecord } from '../dao/source-dao.ts'
import type { WorkflowDao } from '../dao/workflow-dao.ts'
import type { ActivityRecorder } from '../domain/activity-recorder.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock, IdGenerator } from '../domain/clock.ts'
import { requireOwned } from '../domain/ownership.ts'
import { PreviewCopyOf } from '../jobs/job-types.ts'
import { guardUpload } from '../http/upload-guard.ts'
import type { ReceivedUpload } from '../http/upload-guard.ts'
import { pageOf } from '../lists/page.ts'
import { checkedInput } from './checked-input.ts'
import { recordDeletion } from './deletion-activity.ts'
import type { SearchService } from './search-service.ts'
import { toSourceSummary } from './source-summary.ts'
import type { PreviewCopyRequests } from './preview-copy-service.ts'
import type { NewPictureRequests } from './new-picture-requests.ts'
import { namedUsers } from './used-items.ts'
import type { NamedItem } from '@/features/pipeline/named-item'
import type { ImageInspector } from '../tools/image-inspector.ts'
import type { SourceStore, StagedUpload } from '../tools/source-store.ts'

const MISSING = 'That image does not exist.'
const BAD_IDS = 'Those are not the ids of images.'
const BAD_LIST = 'That is not a way to list images.'
const MAX_FILE_NAME_LENGTH = 200
const DEFAULT_FILE_NAME = 'image'
/** How many images one statement deletes. */
const DELETE_BATCH = 500
const NOTHING_TO_DELETE = 'Choose at least one image to delete.'

export type SourceServiceDependencies = {
  sources: SourceDao
  documents: DocumentDao
  workflows: WorkflowDao
  /** Finds which images a request chose. */
  search: Pick<SearchService, 'chosen'>
  store: SourceStore
  inspector: ImageInspector
  clock: Clock
  ids: IdGenerator
  maxUploadBytes: number
  /** Tells the User's open tabs that their library changed. */
  changes: ChangePublisher
  /** Remembers when many were deleted at once. */
  activity: ActivityRecorder
  /** Has the browser's copy of each uploaded image made (decision 4 of the browser preview to-do). */
  previewCopies: PreviewCopyRequests
  /** Has each new image worked out in the background: for search by meaning and its caption (AI tools decisions 80 and 88). */
  newPictures: ReadonlyArray<NewPictureRequests>
}

export type OpenedSource = {
  stream: Readable
  mediaType: string
  fileName: string
  bytes: number
}

/** A name safe to show and to send back as a download name: no folders, no control characters. */
export function cleanFileName(raw: string): string {
  const base = path.basename(raw.replaceAll('\\', '/'))
  const printable = [...base]
    .filter((char) => char.charCodeAt(0) >= 32 && char !== '\u007f')
    .join('')
  const trimmed = printable.trim().slice(0, MAX_FILE_NAME_LENGTH)
  return trimmed === '' || trimmed === '.' || trimmed === '..'
    ? DEFAULT_FILE_NAME
    : trimmed
}

function inUseMessage(users: ReadonlyArray<NamedItem>): string {
  const where = users.length === 1 ? 'there' : 'those'
  return `This image is used by ${namedUsers(users)}. Remove it from ${where} first.`
}

/**
 * Uploaded images. A Source is kept as a file named by its content hash and
 * is never changed; the same image uploaded again by the same User is the
 * same Source.
 */
export class SourceService {
  readonly #deps: SourceServiceDependencies

  constructor(deps: SourceServiceDependencies) {
    this.#deps = deps
  }

  /** Adds an image a request brought, once what the request says of it holds. */
  async receive(
    actor: Actor,
    received: ReceivedUpload,
  ): Promise<SourceSummary> {
    const { body, fileName } = guardUpload(received, this.#deps.maxUploadBytes)
    return toSourceSummary(await this.upload(actor, body, fileName))
  }

  async upload(
    actor: Actor,
    body: AsyncIterable<Uint8Array>,
    fileName: string,
  ): Promise<SourceRecord> {
    const { store, inspector, sources, ids, clock } = this.#deps
    const staged = await store.stage(body, this.#deps.maxUploadBytes)
    try {
      const info = await inspector.inspect(staged.path)
      const { source, created } = await sources.insert({
        id: ids.next(),
        ownerId: actor.userId,
        contentHash: staged.contentHash,
        fileName: cleanFileName(fileName),
        mediaType: info.mediaType,
        bytes: staged.bytes,
        width: info.width,
        height: info.height,
        createdAt: isoNow(clock),
      })
      await this.#keepFile(staged, source, created)
      if (created) {
        this.#changed(actor)
        for (const requests of this.#deps.newPictures)
          await requests.request(actor, source.id)
      }
      await this.#deps.previewCopies.request(actor, {
        of: PreviewCopyOf.Source,
        sourceId: source.id,
      })
      return source
    } catch (error) {
      await staged.discard()
      throw error
    }
  }

  /**
   * The row is written before the file is kept, so a sweep never takes a file
   * that is about to get a row; if keeping the file fails, the new row goes.
   */
  async #keepFile(
    staged: StagedUpload,
    source: SourceRecord,
    created: boolean,
  ): Promise<void> {
    try {
      await staged.commit()
    } catch (error) {
      if (created) await this.#deps.sources.delete(source.id)
      throw error
    }
  }

  /** Which of these files the person's library has already, by content hash. */
  held(actor: Actor, hashes: ReadonlyArray<string>): Promise<Set<string>> {
    return this.#deps.sources.heldHashes(actor.userId, hashes)
  }

  /** A page of the person's images. `input` is what the list takes, still to be checked. */
  async list(actor: Actor, input: unknown = {}): Promise<ImagePage> {
    const query = checkedInput(imageListQuerySchema, input, BAD_LIST)
    const { sources } = this.#deps
    const page = await pageOf(
      { ...query, q: '' },
      {
        descending: isDescending(query.sort),
        find: (request) => sources.listPage(actor.userId, query.sort, request),
        positionOf: ({ source, key }) => ({ key, id: source.id }),
      },
    )
    return {
      ...page,
      items: page.items.map(({ source }) => toSourceSummary(source)),
      total: await sources.countByOwner(actor.userId),
    }
  }

  /** The images asked for by id, in that order; one that is not there, or not the person's, is left out. */
  async lookUp(actor: Actor, input: unknown): Promise<SourceSummary[]> {
    const { ids } = checkedInput(lookUpQuerySchema, input, BAD_IDS)
    const records = await this.#deps.sources.findMany(actor.userId, ids)
    const known = new Map(records.map((record) => [record.id, record]))
    const found: SourceSummary[] = []
    for (const id of new Set(ids)) {
      const record = known.get(id)
      if (record !== undefined) found.push(toSourceSummary(record))
    }
    return found
  }

  async summary(actor: Actor, id: string): Promise<SourceSummary> {
    return toSourceSummary(await this.get(actor, id))
  }

  async get(actor: Actor, id: string): Promise<SourceRecord> {
    return requireOwned(actor, await this.#deps.sources.findById(id), MISSING)
  }

  async open(actor: Actor, id: string): Promise<OpenedSource> {
    const source = await this.get(actor, id)
    return {
      stream: await this.#deps.store.open(source.contentHash),
      mediaType: source.mediaType,
      fileName: source.fileName,
      bytes: source.bytes,
    }
  }

  /** The file for engines that read from disk. The Source must be the actor's. */
  async pathOf(actor: Actor, id: string): Promise<string> {
    const source = await this.get(actor, id)
    return this.#deps.store.pathOf(source.contentHash)
  }

  /**
   * The User's documents and workflows that use the image now: a document as
   * its image, a layer or a second image; a workflow as an input image or in
   * its pipeline, at any depth. A past run keeps its own copy of the workflow
   * it ran, so it does not count.
   */
  async usage(actor: Actor, id: string): Promise<NamedItem[]> {
    await this.get(actor, id)
    return this.#usersOf(actor.userId, id)
  }

  /**
   * Forgets each chosen image nothing uses (see `usage`), and says why each
   * other one was left. `input` says which, by name or as all of them. Their
   * files go with the next sweep, so an upload of the same image at the same
   * moment is never left without one.
   */
  async delete(
    actor: Actor,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<DeletedImages> {
    const selection = checkedInput(
      imageSelectionSchema,
      input,
      NOTHING_TO_DELETE,
    )
    const ids = await this.#deps.search.chosen(actor, selection, signal)
    const left: string[] = []
    const deleted: string[] = []
    try {
      for (let start = 0; start < ids.length; start += DELETE_BATCH) {
        const batch = ids.slice(start, start + DELETE_BATCH)
        const gone = new Set(
          await this.#deps.sources.deleteUnused(actor.userId, batch),
        )
        deleted.push(...gone)
        for (const id of batch) if (!gone.has(id)) left.push(id)
      }
    } finally {
      if (deleted.length > 0) this.#changed(actor)
      await recordDeletion(this.#deps.activity, actor.userId, 'image', deleted)
    }
    const refusals = await this.#refusals(
      actor,
      left.slice(0, MAX_REFUSALS_SHOWN),
    )
    return { deleted: deleted.length, refused: left.length, refusals }
  }

  async #refusals(
    actor: Actor,
    ids: ReadonlyArray<string>,
  ): Promise<RefusedImage[]> {
    const records = await this.#deps.sources.findMany(actor.userId, ids)
    const names = new Map(records.map(({ id, fileName }) => [id, fileName]))
    const refusals: RefusedImage[] = []
    for (const id of ids) {
      const fileName = names.get(id)
      if (fileName === undefined) {
        const because = RefusedBecause.Missing
        refusals.push({ id, fileName: null, because, reason: MISSING })
        continue
      }
      const users = await this.#usersOf(actor.userId, id)
      const because = RefusedBecause.InUse
      const reason =
        users.length === 0 ? SOURCE_IN_USE_MESSAGE : inUseMessage(users)
      refusals.push({ id, fileName, because, reason })
    }
    return refusals
  }

  async #usersOf(ownerId: string, id: string): Promise<NamedItem[]> {
    const users: NamedItem[] = []
    for (const document of await this.#deps.documents.listBySource(id)) {
      if (document.ownerId !== ownerId) continue
      users.push({ kind: 'document', id: document.id, name: document.name })
    }
    for (const workflow of await this.#deps.workflows.listBySource(id)) {
      if (workflow.ownerId !== ownerId) continue
      users.push({ kind: 'workflow', id: workflow.id, name: workflow.name })
    }
    return users
  }

  #changed(actor: Actor): void {
    this.#deps.changes.publish(actor.userId, { type: 'sources.changed' })
  }

  /**
   * Removes stored files that no Source row points at and that are older than
   * the grace period, and stale unfinished uploads. Run at startup and daily.
   */
  async sweepOrphans(graceMs: number): Promise<number> {
    const { store, sources, clock } = this.#deps
    const nowMs = clock.now().getTime()
    await store.removeStaleUploads(graceMs, nowMs)
    let removed = 0
    for (const { contentHash, modifiedMs } of await store.list()) {
      if (nowMs - modifiedMs <= graceMs) continue
      const isUsed = async (): Promise<boolean> =>
        (await sources.countByHash(contentHash)) > 0
      if (await store.removeUnused(contentHash, isUsed)) removed += 1
    }
    return removed
  }
}
