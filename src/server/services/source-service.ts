import path from 'node:path'
import type { Readable } from 'node:stream'

import type { SourceSummary } from '@/features/documents/document'

import type { DocumentDao } from '../dao/document-dao.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import type { SourceDao, SourceRecord } from '../dao/source-dao.ts'
import type { WorkflowDao } from '../dao/workflow-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock, IdGenerator } from '../domain/clock.ts'
import { requireOwned } from '../domain/ownership.ts'
import {
  ConflictError,
  ErrorKind,
  ValidationError,
  isAppError,
} from '../errors.ts'
import { PreviewCopyOf } from '../jobs/job-types.ts'
import type { PreviewCopyRequests } from './preview-copy-service.ts'
import type { NewPictureRequests } from './new-picture-requests.ts'
import type { ItemUser } from './used-items.ts'
import type { ImageInspector } from '../tools/image-inspector.ts'
import type { SourceStore, StagedUpload } from '../tools/source-store.ts'

const MISSING = 'That image does not exist.'
const MAX_FILE_NAME_LENGTH = 200
const DEFAULT_FILE_NAME = 'image'
/** The most images one request may delete, as a workflow may hold this many input images. */
export const MAX_SOURCES_PER_DELETE = 1000
const NOTHING_TO_DELETE = 'Choose at least one image to delete.'
const TOO_MANY_TO_DELETE = `Delete at most ${MAX_SOURCES_PER_DELETE} images at once.`

export type SourceServiceDependencies = {
  sources: SourceDao
  documents: DocumentDao
  workflows: WorkflowDao
  store: SourceStore
  inspector: ImageInspector
  clock: Clock
  ids: IdGenerator
  maxUploadBytes: number
  /** Tells the User's open tabs that their library changed. */
  changes: ChangePublisher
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

/** Why one image of a delete was not deleted: it is not the User's (or does not exist), or something uses it. */
export type RefusedSource = {
  id: string
  kind: typeof ErrorKind.NotFound | typeof ErrorKind.Conflict
  reason: string
}

/** What a delete of several images did with each of them. */
export type DeletedSources = {
  deleted: string[]
  refused: RefusedSource[]
}

/** The part of a Source the browser needs; the bytes are fetched by id. */
export function toSourceSummary(source: SourceRecord): SourceSummary {
  return {
    id: source.id,
    fileName: source.fileName,
    mediaType: source.mediaType,
    bytes: source.bytes,
    width: source.width,
    height: source.height,
  }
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

/** "the document "A", the workflow "B" and the workflow "C"" */
function namedUsers(users: ReadonlyArray<ItemUser>): string {
  const names: string[] = []
  for (const { kind, name } of users) names.push(`the ${kind} "${name}"`)
  const last = names.pop()
  return names.length === 0 ? (last ?? '') : `${names.join(', ')} and ${last}`
}

function inUseMessage(users: ReadonlyArray<ItemUser>): string {
  const where = users.length === 1 ? 'there' : 'those'
  return `This image is used by ${namedUsers(users)}. Remove it from ${where} first.`
}

/** A refusal `deleteMany` reports for one image; anything else is not a refusal and is thrown on. */
function refusalOf(id: string, error: unknown): RefusedSource {
  if (
    isAppError(error) &&
    (error.kind === ErrorKind.NotFound || error.kind === ErrorKind.Conflict)
  ) {
    return { id, kind: error.kind, reason: error.message }
  }
  throw error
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

  list(actor: Actor): Promise<SourceRecord[]> {
    return this.#deps.sources.listByOwner(actor.userId)
  }

  async get(actor: Actor, id: string): Promise<SourceRecord> {
    return requireOwned(actor, await this.#deps.sources.findById(id), MISSING)
  }

  async open(actor: Actor, id: string): Promise<OpenedSource> {
    const source = await this.get(actor, id)
    return {
      stream: this.#deps.store.open(source.contentHash),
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
  async usage(actor: Actor, id: string): Promise<ItemUser[]> {
    await this.get(actor, id)
    return this.#usersOf(actor.userId, id)
  }

  /**
   * Forgets a Source nothing uses (see `usage`), naming what uses it otherwise.
   * Its file goes with the next sweep, so an upload of the same image at the
   * same moment is never left without one.
   */
  async delete(actor: Actor, id: string): Promise<void> {
    await this.#delete(actor, id)
    this.#changed(actor)
  }

  /**
   * The check names what uses the image; the database has the last word, as a
   * document or workflow may have been given the image since the check, and
   * then what uses it is read again to name it.
   */
  async #delete(actor: Actor, id: string): Promise<void> {
    await this.get(actor, id)
    const users = await this.#usersOf(actor.userId, id)
    if (users.length > 0) throw new ConflictError(inUseMessage(users))
    try {
      await this.#deps.sources.delete(id)
    } catch (error) {
      if (!(isAppError(error) && error.kind === ErrorKind.Conflict)) throw error
      const late = await this.#usersOf(actor.userId, id)
      if (late.length === 0) throw error
      throw new ConflictError(inUseMessage(late), { cause: error })
    }
  }

  /**
   * Deletes each image, as `delete` does, and says why each one it could not
   * delete was refused; a refusal never stops the rest. An image named twice
   * is deleted once. Any other failure stops the delete and is thrown.
   */
  async deleteMany(
    actor: Actor,
    ids: ReadonlyArray<string>,
  ): Promise<DeletedSources> {
    const unique = [...new Set(ids)]
    if (unique.length === 0) throw new ValidationError(NOTHING_TO_DELETE)
    if (unique.length > MAX_SOURCES_PER_DELETE) {
      throw new ValidationError(TOO_MANY_TO_DELETE)
    }
    const result: DeletedSources = { deleted: [], refused: [] }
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

  async #usersOf(ownerId: string, id: string): Promise<ItemUser[]> {
    const users: ItemUser[] = []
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
      if ((await sources.countByHash(contentHash)) > 0) continue
      await store.remove(contentHash)
      removed += 1
    }
    return removed
  }
}
