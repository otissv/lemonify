import type {
  DocumentSummary,
  DocumentView,
} from '@/features/documents/document'
import { MAX_DOCUMENT_NAME_LENGTH } from '@/features/documents/document'
import type { SourceSummary } from '@/features/documents/document'
import {
  InvalidChangeError,
  MAX_HISTORY_ENTRIES,
  applyChange,
  planChange,
} from '@/features/pipeline/document-change'
import type { DocumentChange } from '@/features/pipeline/document-change'
import { canvasOfSize, canvasSchema } from '@/features/pipeline/canvas'
import type { Canvas } from '@/features/pipeline/canvas'
import { pipelineOperandSourceIds } from '@/features/pipeline/image-operands'
import {
  createImageLayerStep,
  isLayerStep,
  layerKind,
} from '@/features/pipeline/layer-kinds'
import {
  createPipeline,
  leafSteps,
  originalSourceId,
} from '@/features/pipeline/pipeline'
import { DocumentPipelineSchema } from '@/features/pipeline/input-layer-rules'
import type { Pipeline } from '@/features/pipeline/pipeline'
import { STALE_DOCUMENT_MESSAGE } from '../dao/document-dao.ts'
import type { DocumentDao, DocumentRecord } from '../dao/document-dao.ts'
import type { SourceDao } from '../dao/source-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock, IdGenerator } from '../domain/clock.ts'
import { requireOwned } from '../domain/ownership.ts'
import { ConflictError, ValidationError } from '../errors.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import { toSourceSummary } from './source-service.ts'
import type { UsedItems } from './used-items.ts'

const MISSING_IMAGE = 'That image does not exist.'
const MISSING_OPERAND = 'An image used by this step does not exist.'
const NOTHING_TO_UNDO = 'There is nothing to undo.'
const NOTHING_TO_REDO = 'There is nothing to redo.'

/** What else has to go when a Document is deleted: its Results, its Jobs. */
export interface DocumentCleanup {
  onDocumentDeleted(actor: Actor, documentId: string): Promise<void>
}

export type DocumentServiceDependencies = {
  documents: DocumentDao
  sources: SourceDao
  clock: Clock
  ids: IdGenerator
  cleanup: DocumentCleanup
  /** Tells the person's open tabs what changed. */
  changes: ChangePublisher
  /** The rules for layers that use other documents and workflows. */
  usedItems: UsedItems
}

function cleanName(raw: string): string {
  const name = raw.trim()
  if (name === '') throw new ValidationError('Enter a name.')
  if (name.length > MAX_DOCUMENT_NAME_LENGTH) {
    throw new ValidationError(
      `Use ${MAX_DOCUMENT_NAME_LENGTH} characters or fewer.`,
    )
  }
  return name
}

function nameFromFile(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName
  return stem.slice(0, MAX_DOCUMENT_NAME_LENGTH).trim() || 'Image'
}

/**
 * The editable thing: an image's Pipeline and History. Every method takes the
 * actor and checks ownership first, so the rule holds for a web request, a
 * CLI command and a queued Job alike.
 */
export class DocumentService {
  readonly #deps: DocumentServiceDependencies

  constructor(deps: DocumentServiceDependencies) {
    this.#deps = deps
  }

  /** Opens an image as a new Document: a canvas the size of the image, with the image as its first layer. The canvas is set once, here; after that nothing follows the image. */
  async create(
    actor: Actor,
    sourceId: string,
    name?: string,
  ): Promise<DocumentView> {
    const { sources, documents, clock, ids } = this.#deps
    const source = requireOwned(
      actor,
      await sources.findById(sourceId),
      MISSING_IMAGE,
    )
    const now = isoNow(clock)
    const record: DocumentRecord = {
      id: ids.next(),
      ownerId: actor.userId,
      name:
        name === undefined ? nameFromFile(source.fileName) : cleanName(name),
      pipeline: createPipeline(canvasOfSize(source.width, source.height), [
        createImageLayerStep(source.id),
      ]),
      revision: 0,
      historyCursor: 0,
      createdAt: now,
      updatedAt: now,
    }
    await documents.insert(record, [source.id])
    this.#announceList(actor)
    return this.#view(record)
  }

  /** Makes a new Document with nothing in it, on the canvas given. */
  async createBlank(
    actor: Actor,
    canvas: Canvas,
    name: string,
  ): Promise<DocumentView> {
    const checked = canvasSchema.safeParse(canvas)
    if (!checked.success) {
      throw new ValidationError(
        checked.error.issues[0]?.message ?? 'That canvas is not valid.',
      )
    }
    const { documents, clock, ids } = this.#deps
    const now = isoNow(clock)
    const record: DocumentRecord = {
      id: ids.next(),
      ownerId: actor.userId,
      name: cleanName(name),
      pipeline: createPipeline(checked.data),
      revision: 0,
      historyCursor: 0,
      createdAt: now,
      updatedAt: now,
    }
    await documents.insert(record, [])
    this.#announceList(actor)
    return this.#view(record)
  }

  /**
   * Makes a Document from a Pipeline that already exists, such as one read from
   * a document file. Every image it uses must be the actor's own.
   */
  async createFromPipeline(
    actor: Actor,
    name: string,
    pipeline: Pipeline,
  ): Promise<DocumentView> {
    const checked = DocumentPipelineSchema.safeParse(pipeline)
    if (!checked.success) {
      throw new ValidationError(
        checked.error.issues[0]?.message ?? 'That pipeline is not valid.',
      )
    }
    const operandSourceIds = await this.#ownedOperands(actor, checked.data)
    const id = this.#deps.ids.next()
    await this.#checkUsed(actor, id, checked.data)
    const now = isoNow(this.#deps.clock)
    const record: DocumentRecord = {
      id,
      ownerId: actor.userId,
      name: cleanName(name),
      pipeline: checked.data,
      revision: 0,
      historyCursor: 0,
      createdAt: now,
      updatedAt: now,
    }
    await this.#deps.documents.insert(record, operandSourceIds)
    this.#announceList(actor)
    return this.#view(record)
  }

  async list(actor: Actor): Promise<DocumentSummary[]> {
    const { documents } = this.#deps
    const summaries: DocumentSummary[] = []
    for (const record of await documents.listByOwner(actor.userId)) {
      const sources = await this.#openedSources(record.pipeline)
      summaries.push({
        id: record.id,
        name: record.name,
        source: originalSource(record.pipeline, sources),
        revision: record.revision,
        updatedAt: record.updatedAt,
      })
    }
    return summaries
  }

  async get(actor: Actor, id: string): Promise<DocumentView> {
    return this.#view(await this.#owned(actor, id))
  }

  async rename(actor: Actor, id: string, name: string): Promise<DocumentView> {
    await this.#owned(actor, id)
    const renamed = await this.#deps.documents.rename(
      id,
      cleanName(name),
      isoNow(this.#deps.clock),
    )
    this.#announceUpdated(actor, renamed)
    this.#announceList(actor)
    return this.#view(renamed)
  }

  /** Moves one of the User's Documents to a place in their list. */
  async move(actor: Actor, id: string, index: number): Promise<void> {
    await this.#owned(actor, id)
    await this.#deps.documents.move(actor.userId, id, index)
    this.#announceList(actor)
  }

  async delete(actor: Actor, id: string): Promise<void> {
    await this.#owned(actor, id)
    await this.#deps.usedItems.requireUnused(actor.userId, {
      kind: 'document',
      id,
    })
    await this.#deps.cleanup.onDocumentDeleted(actor, id)
    await this.#deps.documents.delete(id)
    this.#deps.changes.publish(actor.userId, {
      type: 'document.deleted',
      documentId: id,
    })
    this.#announceList(actor)
  }

  /** Applies one edit as one History entry; `revision` is the one the caller last saw. */
  async change(
    actor: Actor,
    id: string,
    revision: number,
    change: DocumentChange,
  ): Promise<DocumentView> {
    const record = await this.#current(actor, id, revision)
    const planned = this.#plan(record.pipeline, change)
    if (planned === null) return this.#view(record)
    const operandSourceIds = await this.#ownedOperands(actor, planned.pipeline)
    await this.#checkUsed(actor, id, planned.pipeline)
    const changed = await this.#deps.documents.applyChange({
      id,
      expectedRevision: revision,
      pipeline: planned.pipeline,
      operandSourceIds,
      patch: planned.patch,
      maxEntries: MAX_HISTORY_ENTRIES,
      now: isoNow(this.#deps.clock),
    })
    this.#announceEdit(actor, record, changed)
    await this.#announcePicture(actor, id)
    return this.#view(changed)
  }

  undo(actor: Actor, id: string, revision: number): Promise<DocumentView> {
    return this.#step(actor, id, revision, -1)
  }

  redo(actor: Actor, id: string, revision: number): Promise<DocumentView> {
    return this.#step(actor, id, revision, 0)
  }

  /**
   * Undo applies the inverse of the entry below the cursor; redo applies the
   * forward change of the entry at the cursor.
   */
  async #step(
    actor: Actor,
    id: string,
    revision: number,
    offset: -1 | 0,
  ): Promise<DocumentView> {
    const { documents, clock } = this.#deps
    const record = await this.#current(actor, id, revision)
    const position = record.historyCursor + offset
    const entry = await documents.findEntry(id, position)
    if (entry === null) {
      throw new ValidationError(
        offset === -1 ? NOTHING_TO_UNDO : NOTHING_TO_REDO,
      )
    }
    const change = offset === -1 ? entry.patch.inverse : entry.patch.forward
    const pipeline = this.#apply(record.pipeline, change)
    await this.#checkUsed(actor, id, pipeline)
    const moved = await documents.moveCursor({
      id,
      expectedRevision: revision,
      pipeline,
      operandSourceIds: pipelineOperandSourceIds(pipeline),
      cursor:
        offset === -1 ? record.historyCursor - 1 : record.historyCursor + 1,
      now: isoNow(clock),
    })
    this.#announceEdit(actor, record, moved)
    await this.#announcePicture(actor, id)
    return this.#view(moved)
  }

  #announceList(actor: Actor): void {
    this.#deps.changes.publish(actor.userId, { type: 'documents.changed' })
  }

  #announceUpdated(actor: Actor, record: DocumentRecord): void {
    this.#deps.changes.publish(actor.userId, {
      type: 'document.updated',
      documentId: record.id,
      revision: record.revision,
      updatedAt: record.updatedAt,
    })
  }

  /** After an edit, undo or redo: the document moved on, and the list too when it now shows another image. */
  #announcePicture(actor: Actor, id: string): Promise<void> {
    const { usedItems, changes } = this.#deps
    return usedItems.announcePictureChanged(
      actor.userId,
      { kind: 'document', id },
      changes,
    )
  }

  #announceEdit(
    actor: Actor,
    before: DocumentRecord,
    after: DocumentRecord,
  ): void {
    this.#announceUpdated(actor, after)
    if (
      originalSourceId(before.pipeline) !== originalSourceId(after.pipeline)
    ) {
      this.#announceList(actor)
    }
  }

  /** The Document, if it is still on the revision the caller saw. */
  async #current(
    actor: Actor,
    id: string,
    revision: number,
  ): Promise<DocumentRecord> {
    const record = await this.#owned(actor, id)
    if (record.revision !== revision)
      throw new ConflictError(STALE_DOCUMENT_MESSAGE)
    return record
  }

  async #owned(actor: Actor, id: string): Promise<DocumentRecord> {
    return requireOwned(
      actor,
      await this.#deps.documents.findById(id),
      MISSING_IMAGE,
    )
  }

  #plan(pipeline: Pipeline, change: DocumentChange) {
    try {
      return planChange(pipeline, change)
    } catch (error) {
      throw asValidation(error)
    }
  }

  #apply(pipeline: Pipeline, change: DocumentChange): Pipeline {
    try {
      return applyChange(pipeline, change)
    } catch (error) {
      throw asValidation(error)
    }
  }

  /** The documents and workflows the layers use must be the actor's own, never lead back to this document, and stay within the depth limit. */
  #checkUsed(actor: Actor, id: string, pipeline: Pipeline): Promise<void> {
    return this.#deps.usedItems.check(
      actor.userId,
      { kind: 'document', id },
      pipeline,
    )
  }

  /** Every Source a Pipeline uses (as a layer or as a second image) must be the actor's own. */
  async #ownedOperands(actor: Actor, pipeline: Pipeline): Promise<string[]> {
    const ids = pipelineOperandSourceIds(pipeline)
    for (const id of ids) {
      requireOwned(
        actor,
        await this.#deps.sources.findById(id),
        MISSING_OPERAND,
      )
    }
    return ids
  }

  /** The images the layers use, in order, leaving out any that are gone. */
  async #openedSources(pipeline: Pipeline): Promise<SourceSummary[]> {
    const summaries: SourceSummary[] = []
    const seen = new Set<string>()
    for (const step of leafSteps(pipeline)) {
      if (!isLayerStep(step)) continue
      for (const id of layerKind(step).sourceIds(step)) {
        if (seen.has(id)) continue
        seen.add(id)
        const source = await this.#deps.sources.findById(id)
        if (source !== null) summaries.push(toSourceSummary(source))
      }
    }
    return summaries
  }

  async #view(record: DocumentRecord): Promise<DocumentView> {
    const { documents } = this.#deps
    const sources = await this.#openedSources(record.pipeline)
    const source = originalSource(record.pipeline, sources)
    const undo = await documents.findEntry(record.id, record.historyCursor - 1)
    const redo = await documents.findEntry(record.id, record.historyCursor)
    return {
      id: record.id,
      name: record.name,
      source,
      sources,
      pipeline: record.pipeline,
      revision: record.revision,
      canUndo: undo !== null,
      canRedo: redo !== null,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    }
  }
}

/** The image of the first image layer that is on, when that image is still there: the document's original. */
function originalSource(
  pipeline: Pipeline,
  sources: ReadonlyArray<SourceSummary>,
): SourceSummary | null {
  const id = originalSourceId(pipeline)
  return sources.find((source) => source.id === id) ?? null
}

function asValidation(error: unknown): unknown {
  return error instanceof InvalidChangeError
    ? new ValidationError(error.message, { cause: error })
    : error
}
