import type { HistoryPatch } from '@/features/pipeline/document-change'
import type { Pipeline } from '@/features/pipeline/pipeline'
import type { StrokeRecord } from '../painting/stroke-records.ts'
import type { DepthRecord } from '../portrait/depth-records.ts'

export const STALE_DOCUMENT_MESSAGE =
  'This image was changed somewhere else. Reload it to see the latest version.'

/** The owner's strokes would go past the bytes they may keep; nothing of the change is saved. */
export class StrokeQuotaError extends Error {
  readonly limit: number

  constructor(limit: number) {
    super(`The strokes would take more than the ${limit} bytes allowed.`)
    this.name = 'StrokeQuotaError'
    this.limit = limit
  }
}

/** The owner's Portrait focus depths would go past the bytes they may keep; nothing of the change is saved. */
export class DepthQuotaError extends Error {
  readonly limit: number

  constructor(limit: number) {
    super(`The depths would take more than the ${limit} bytes allowed.`)
    this.name = 'DepthQuotaError'
    this.limit = limit
  }
}

/** Portrait focus depths saved with a change or a new document, and the most bytes of depths their owner may keep (AI tools decision 40). */
export type NewDepths = {
  depths: DepthRecord[]
  byteLimit: number
}

/** Strokes saved with a change or a new document, and the most bytes of strokes their owner may keep. */
export type NewStrokes = {
  strokes: StrokeRecord[]
  byteLimit: number
}

export type DocumentRecord = {
  id: string
  ownerId: string
  name: string
  pipeline: Pipeline
  revision: number
  /** The position the next change will take; entries below it are applied. */
  historyCursor: number
  createdAt: string
  updatedAt: string
}

export type HistoryEntryRecord = {
  documentId: string
  position: number
  patch: HistoryPatch
  createdAt: string
}

export type RecordedChange = {
  id: string
  expectedRevision: number
  pipeline: Pipeline
  operandSourceIds: string[]
  patch: HistoryPatch
  maxEntries: number
  now: string
  /** Strokes to store with the change (a new one, or a painting copied from another of the owner's documents) and the owner's limit. One already stored is left as it was. */
  painted?: NewStrokes
  /** Depths to store with the change (a new one, or one copied from another of the owner's documents) and the owner's limit. One already stored is left as it was. */
  depths?: NewDepths
}

export type MovedCursor = {
  id: string
  expectedRevision: number
  pipeline: Pipeline
  operandSourceIds: string[]
  cursor: number
  now: string
}

/**
 * Every method is one whole operation. The ones that change a Document check
 * its revision and fail with a ConflictError if it moved, so two tabs never
 * overwrite each other.
 */
export interface DocumentDao {
  /** Stores the Document, links the Sources its Pipeline uses and stores the strokes it is painted with and the depths its Portrait focus steps name, in one transaction. */
  insert(
    document: DocumentRecord,
    sourceIds: string[],
    painted?: NewStrokes,
    depths?: NewDepths,
  ): Promise<void>
  findById(id: string): Promise<DocumentRecord | null>
  /** In the order the owner keeps them in, which starts with the newest first; changes and renames do not move a Document. */
  listByOwner(ownerId: string): Promise<DocumentRecord[]>
  /**
   * Moves the Document to `index` in the owner's list (a place beyond either
   * end puts it at that end), keeping the others in their order. Fails with a
   * NotFoundError when the owner has no such Document.
   */
  move(ownerId: string, id: string, index: number): Promise<void>
  rename(id: string, name: string, now: string): Promise<DocumentRecord>
  /** Removes the Document, its History, its operand links, its strokes and its depths. */
  delete(id: string): Promise<void>
  /**
   * Writes the new Pipeline, drops the undone entries, records the patch at the
   * cursor, trims the oldest entries beyond `maxEntries`, links the operand
   * Sources, stores the change's strokes and depths, drops the strokes and
   * depths that neither the Pipeline nor the History reaches any more, and
   * raises the revision, all in one transaction. Fails with a
   * StrokeQuotaError or a DepthQuotaError, saving nothing, when the owner's
   * strokes or depths would then take more than the limit given with them.
   */
  applyChange(change: RecordedChange): Promise<DocumentRecord>
  /** Writes the Pipeline an undo or redo produced and moves the cursor. */
  moveCursor(move: MovedCursor): Promise<DocumentRecord>
  findEntry(
    documentId: string,
    position: number,
  ): Promise<HistoryEntryRecord | null>
  /** The entries from position `from` up to but not including `to`, in order; positions it does not hold are left out. */
  listEntries(
    documentId: string,
    from: number,
    to: number,
  ): Promise<HistoryEntryRecord[]>
  /** Documents whose Pipeline uses the Source, as its image, a layer or a second image. */
  listBySource(sourceId: string): Promise<DocumentRecord[]>
  /** The Documents whose Pipeline uses this LUT, most recently changed first. */
  listByLut(lutId: string): Promise<DocumentRecord[]>
  /** The document's strokes from the first up to \`head\`, in the order they were painted; empty when it has no such stroke. */
  strokeChain(documentId: string, head: string): Promise<StrokeRecord[]>
  /** One of the document's strokes, or null when it has none with that id. */
  findStroke(documentId: string, id: string): Promise<StrokeRecord | null>
  /** The same, from whichever of the owner's documents holds \`head\`. */
  ownedStrokeChain(ownerId: string, head: string): Promise<StrokeRecord[]>
  /** How many bytes of strokes the owner keeps, in all their documents. */
  strokeBytes(ownerId: string): Promise<number>
  /** The PNG of one of the document's depths, or null when it keeps none with that digest. */
  findDepth(documentId: string, digest: string): Promise<Uint8Array | null>
  /** The same, from whichever of the owner's documents keeps it. */
  ownedDepth(ownerId: string, digest: string): Promise<Uint8Array | null>
  /** Whether any of the owner's documents keeps the depth, without reading it. */
  ownsDepth(ownerId: string, digest: string): Promise<boolean>
  /** How many bytes of depths the owner keeps, in all their documents. */
  depthBytes(ownerId: string): Promise<number>
}
