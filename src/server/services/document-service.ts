import { stepLutIds } from '@/features/luts/lut-ids'
import { MISSING_LUT_MESSAGE, canUseLut } from '../dao/lut-dao.ts'
import type { LutDao } from '../dao/lut-dao.ts'
import type {
  DocumentSort,
  DocumentSummary,
  DocumentView,
} from '@/features/documents/document'
import {
  blankDocumentSchema,
  documentDetailsSchema,
  documentEditSchema,
  documentFromImageSchema,
  documentListQuerySchema,
  documentStepSchema,
} from '@/features/documents/document-requests'
import type { Page } from '@/features/lists/list-query'
import {
  DocumentNameSchema,
  MAX_DOCUMENT_NAME_LENGTH,
} from '@/features/documents/document'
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
  canRedoIn,
  canUndoIn,
  editHistoryOf,
  historyRange,
} from '@/features/pipeline/edit-history'
import {
  createPixelLayerStep,
  isPixelLayer,
  isLayerStep,
  layerKind,
} from '@/features/pipeline/layer-kinds'
import {
  createPipeline,
  findStep,
  leafSteps,
  originalSourceId,
} from '@/features/pipeline/pipeline'
import { DocumentPipelineSchema } from '@/features/pipeline/input-layer-rules'
import { addedStroke } from '@/features/pipeline/document-change'
import { PAINTING_GONE } from '@/features/painting/painting'
import type { Stroke } from '@/features/painting/stroke'
import type { Pipeline } from '@/features/pipeline/pipeline'
import {
  DepthQuotaError,
  STALE_DOCUMENT_MESSAGE,
  StrokeQuotaError,
} from '../dao/document-dao.ts'
import type {
  DocumentDao,
  DocumentRecord,
  NewStrokes,
} from '../dao/document-dao.ts'
import { paintingHeads, storedStroke } from '../painting/stroke-records.ts'
import type { StrokeRecord } from '../painting/stroke-records.ts'
import type { DepthRecord } from '../portrait/depth-records.ts'
import { keptDepths } from './kept-depths.ts'
import type { SourceDao } from '../dao/source-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock, IdGenerator } from '../domain/clock.ts'
import { requireOwned } from '../domain/ownership.ts'
import {
  ConflictError,
  LimitError,
  NotFoundError,
  ValidationError,
} from '../errors.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import { pageOf } from '../lists/page.ts'
import { checkedInput } from './checked-input.ts'
import { toSourceSummary } from './source-summary.ts'
import type { UsedItems } from './used-items.ts'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

const MISSING_IMAGE = 'That image does not exist.'
const MISSING_OPERAND = 'An image used by this step does not exist.'
const NOTHING_TO_UNDO = 'There is nothing to undo.'
const NOTHING_TO_REDO = 'There is nothing to redo.'
const STROKE_ALREADY_PAINTED = 'That stroke is already painted.'
const BAD_LIST = 'That is not a way to list documents.'
const BAD_DOCUMENT = 'Give an image or a canvas to make a document from.'
const BAD_DETAILS = 'That name or place is not valid.'
const BAD_EDIT = 'That change is not valid.'

/** Whether an order starts with the greatest: the latest date. */
const DESCENDING: Record<DocumentSort, boolean> = {
  order: false,
  changed: true,
  newest: true,
  name: false,
}

/** What else has to go when a Document is deleted: its Results, its Jobs. */
export interface DocumentCleanup {
  onDocumentDeleted(actor: Actor, documentId: string): Promise<void>
}

export type DocumentServiceDependencies = {
  documents: DocumentDao
  luts: LutDao
  sources: SourceDao
  clock: Clock
  ids: IdGenerator
  cleanup: DocumentCleanup
  /** Tells the person's open tabs what changed. */
  changes: ChangePublisher
  /** The rules for layers that use other documents and workflows. */
  usedItems: UsedItems
  /** The most bytes of painting strokes one User may keep, in all their documents. */
  strokeByteLimit: number
  /** The most bytes of Portrait focus depths one User may keep, in all their documents (AI tools decision 40). */
  depthByteLimit: number
}

function cleanName(raw: string): string {
  const parsed = DocumentNameSchema.safeParse(raw)
  if (!parsed.success) {
    throw new ValidationError(
      writtenIssueMessage(parsed.error, 'Enter a name.'),
    )
  }
  return parsed.data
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

  /** Makes the Document a request asks for: from an image, or blank on the canvas it gives. */
  make(actor: Actor, input: unknown): Promise<DocumentView> {
    if (typeof input === 'object' && input !== null && 'canvas' in input) {
      const { canvas, name } = checkedInput(
        blankDocumentSchema,
        input,
        BAD_DOCUMENT,
      )
      return this.createBlank(actor, canvas, name)
    }
    const { sourceId, name } = checkedInput(
      documentFromImageSchema,
      input,
      BAD_DOCUMENT,
    )
    return this.create(actor, sourceId, name)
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
        createPixelLayerStep(source.id),
      ]),
      revision: 0,
      detailsRevision: 0,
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
        writtenIssueMessage(checked.error, 'That canvas is not valid.'),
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
      detailsRevision: 0,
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
    /** The paintings that come with it, such as from a document file: each layer's strokes, first to newest. A painting not given here is copied from the actor's own documents. */
    paintings: ReadonlyArray<ReadonlyArray<Stroke>> = [],
    /** The Portrait focus depths that come with it, such as from a document file. A depth not given here is copied from the actor's own documents. */
    depths: ReadonlyArray<DepthRecord> = [],
  ): Promise<DocumentView> {
    const checked = DocumentPipelineSchema.safeParse(pipeline)
    if (!checked.success) {
      throw new ValidationError(
        writtenIssueMessage(checked.error, 'That pipeline is not valid.'),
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
      detailsRevision: 0,
      historyCursor: 0,
      createdAt: now,
      updatedAt: now,
    }
    const strokes = await this.#paintingStrokes(
      actor,
      id,
      checked.data,
      givenStrokes(paintings),
    )
    const kept = await this.#keptDepths(actor, id, checked.data, depths)
    await this.#saving(() =>
      this.#deps.documents.insert(record, operandSourceIds, strokes, kept),
    )
    this.#announceList(actor)
    return this.#view(record)
  }

  /** One page of the User's Documents, as `documentListQuerySchema` asks for it. */
  async list(
    actor: Actor,
    input: unknown = {},
  ): Promise<Page<DocumentSummary>> {
    const query = checkedInput(documentListQuerySchema, input, BAD_LIST)
    const { q: search, sort } = query
    const page = await pageOf(query, {
      descending: DESCENDING[sort],
      find: (request) =>
        this.#deps.documents.listPage(actor.userId, { search, sort }, request),
      positionOf: ({ key, summary }) => ({ key, id: summary.id }),
    })
    return { ...page, items: page.items.map(({ summary }) => summary) }
  }

  /** The names the User's Documents have, for a new one to differ from. */
  async names(actor: Actor): Promise<Array<{ name: string }>> {
    const names = await this.#deps.documents.listNames(actor.userId)
    return names.map((name) => ({ name }))
  }

  async get(actor: Actor, id: string): Promise<DocumentView> {
    return this.#view(await this.#owned(actor, id))
  }

  /**
   * Renames a Document, puts it before or after another in the User's own
   * order, or both. The input names the `detailsRevision` it was made on, and
   * is refused when the name or place was changed since.
   */
  async update(
    actor: Actor,
    id: string,
    input: unknown,
  ): Promise<DocumentSummary> {
    const { detailsRevision, name, place } = checkedInput(
      documentDetailsSchema,
      input,
      BAD_DETAILS,
    )
    const updated = await this.#deps.documents.updateDetails({
      id,
      ownerId: actor.userId,
      expectedRevision: detailsRevision,
      ...(name === undefined ? {} : { name }),
      ...(place === undefined ? {} : { place }),
      now: isoNow(this.#deps.clock),
    })
    if (name !== undefined) this.#announceUpdated(actor, updated)
    this.#announceList(actor)
    return updated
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

  /** Makes the change a request asks for, on the revision it names. */
  edit(actor: Actor, id: string, input: unknown): Promise<DocumentView> {
    const { revision, change } = checkedInput(
      documentEditSchema,
      input,
      BAD_EDIT,
    )
    return this.change(actor, id, revision, change)
  }

  /** Undoes the last change, on the revision a request names. */
  undoEdit(actor: Actor, id: string, input: unknown): Promise<DocumentView> {
    const { revision } = checkedInput(documentStepSchema, input, BAD_EDIT)
    return this.undo(actor, id, revision)
  }

  /** Redoes the change undone last, on the revision a request names. */
  redoEdit(actor: Actor, id: string, input: unknown): Promise<DocumentView> {
    const { revision } = checkedInput(documentStepSchema, input, BAD_EDIT)
    return this.redo(actor, id, revision)
  }

  /** Applies one edit as one History entry; `revision` is the one the caller last saw. `depths` are the Portrait focus depths the change names that are new, such as one just worked out. */
  async change(
    actor: Actor,
    id: string,
    revision: number,
    change: DocumentChange,
    depths: ReadonlyArray<DepthRecord> = [],
  ): Promise<DocumentView> {
    const record = await this.#current(actor, id, revision)
    const planned = this.#plan(record.pipeline, change)
    if (planned === null) return this.#view(record)
    const operandSourceIds = await this.#ownedOperands(actor, planned.pipeline)
    await this.#checkUsed(actor, id, planned.pipeline)
    const painted = await this.#paintingStrokes(
      actor,
      id,
      planned.pipeline,
      await this.#newStroke(record, change),
    )
    const kept = await this.#keptDepths(actor, id, planned.pipeline, depths)
    const changed = await this.#saving(() =>
      this.#deps.documents.applyChange({
        id,
        expectedRevision: revision,
        pipeline: planned.pipeline,
        operandSourceIds,
        patch: planned.patch,
        maxEntries: MAX_HISTORY_ENTRIES,
        now: isoNow(this.#deps.clock),
        painted,
        depths: kept,
      }),
    )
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
      throw offset === -1
        ? new ValidationError(NOTHING_TO_UNDO, { code: 'nothing_to_undo' })
        : new ValidationError(NOTHING_TO_REDO, { code: 'nothing_to_redo' })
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

  #announceUpdated(
    actor: Actor,
    record: Pick<DocumentRecord, 'id' | 'revision' | 'updatedAt'>,
  ): void {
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
      throw new ConflictError(STALE_DOCUMENT_MESSAGE, {
        code: 'out_of_date',
        field: 'revision',
      })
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

  /** The stroke a change paints, stored after the layer's newest; none for any other change. */
  async #newStroke(
    record: DocumentRecord,
    change: DocumentChange,
  ): Promise<StrokeRecord[]> {
    const stroke = addedStroke(change)
    if (
      stroke === undefined ||
      (change.type !== 'add-stroke' && change.type !== 'add-mask-stroke')
    )
      return []
    const { documents } = this.#deps
    if ((await documents.findStroke(record.id, stroke.id)) !== null) {
      throw new ValidationError(STROKE_ALREADY_PAINTED)
    }
    const head =
      change.type === 'add-mask-stroke'
        ? maskPaintingOfStep(record.pipeline, change.stepId)
        : paintingOfStep(record.pipeline, change.stepId)
    if (head === undefined) return [storedStroke(stroke, null)]
    const parent = await documents.findStroke(record.id, head)
    if (parent === null) throw new ValidationError(PAINTING_GONE)
    return [storedStroke(stroke, parent)]
  }

  /**
   * The strokes to save with `pipeline`: `given`, and for every painting the
   * document does not hold yet, its strokes copied from another of the actor's
   * documents, so each document keeps its own (decision 17 of the painting
   * to-do). A painting found nowhere is refused.
   */
  async #paintingStrokes(
    actor: Actor,
    documentId: string,
    pipeline: Pipeline,
    given: ReadonlyArray<StrokeRecord>,
  ): Promise<NewStrokes> {
    const { documents, strokeByteLimit } = this.#deps
    const strokes = [...given]
    const known = new Set(given.map((each) => each.id))
    for (const head of paintingHeads(pipeline)) {
      if (known.has(head)) continue
      if ((await documents.findStroke(documentId, head)) !== null) continue
      const chain = await documents.ownedStrokeChain(actor.userId, head)
      if (chain.length === 0) throw new ValidationError(PAINTING_GONE)
      for (const each of chain) {
        if (known.has(each.id)) continue
        known.add(each.id)
        strokes.push(each)
      }
    }
    return { strokes, byteLimit: strokeByteLimit }
  }

  #keptDepths(
    actor: Actor,
    documentId: string,
    pipeline: Pipeline,
    given: ReadonlyArray<DepthRecord>,
  ) {
    const { documents, depthByteLimit } = this.#deps
    return keptDepths(
      documents,
      actor,
      documentId,
      pipeline,
      given,
      depthByteLimit,
    )
  }

  /** Runs a save, reporting strokes or depths past the owner's limit in plain words. */
  async #saving<T>(save: () => Promise<T>): Promise<T> {
    try {
      return await save()
    } catch (error) {
      if (error instanceof DepthQuotaError)
        throw new LimitError(
          `Portrait focus depths can take at most ${error.limit.toLocaleString('en')} bytes in all your documents. Delete documents you no longer use.`,
          { cause: error },
        )
      if (!(error instanceof StrokeQuotaError)) throw error
      throw new LimitError(
        `Paintings can take at most ${error.limit.toLocaleString('en')} bytes in all your documents. Clear the painting of layers you no longer need, or delete documents you no longer use.`,
        { cause: error },
      )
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
    for (const id of stepLutIds(pipeline.steps)) {
      if (!canUseLut(await this.#deps.luts.findById(id), actor.userId)) {
        throw new NotFoundError(MISSING_LUT_MESSAGE)
      }
    }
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
    const { documents, usedItems } = this.#deps
    const sources = await this.#openedSources(record.pipeline)
    const source = originalSource(record.pipeline, sources)
    const { from, to } = historyRange(record.historyCursor)
    const entries = await documents.listEntries(record.id, from, to)
    const history = editHistoryOf(entries, record.historyCursor)
    return {
      id: record.id,
      name: record.name,
      source,
      sources,
      used: await usedItems.namesIn(record.ownerId, record.pipeline),
      pipeline: record.pipeline,
      revision: record.revision,
      detailsRevision: record.detailsRevision,
      canUndo: canUndoIn(history),
      canRedo: canRedoIn(history),
      history,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    }
  }
}

/** The newest stroke of the painting of pixel layer `stepId`, or undefined when it has none. */
function paintingOfStep(
  pipeline: Pipeline,
  stepId: string,
): string | undefined {
  const step = findStep(pipeline, stepId)?.step
  return step !== undefined && isPixelLayer(step)
    ? step.painting?.head
    : undefined
}

/** The newest stroke of a step's mask's painting, or undefined when it is unpainted. */
function maskPaintingOfStep(
  pipeline: Pipeline,
  stepId: string,
): string | undefined {
  return findStep(pipeline, stepId)?.step.mask?.painting?.head
}

/** Each given painting's strokes as stored, in order, each after the one before it. */
function givenStrokes(
  paintings: ReadonlyArray<ReadonlyArray<Stroke>>,
): StrokeRecord[] {
  const records: StrokeRecord[] = []
  for (const painting of paintings) {
    let parent: StrokeRecord | null = null
    for (const stroke of painting) {
      const record = storedStroke(stroke, parent)
      records.push(record)
      parent = record
    }
  }
  return records
}

/** The image of the first pixel layer that is on, when that image is still there: the document's original. */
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
