import { ConflictError, NotFoundError } from '../../errors.ts'
import { stepLutIds } from '@/features/luts/lut-ids'
import {
  DepthQuotaError,
  STALE_DOCUMENT_MESSAGE,
  StrokeQuotaError,
} from '../document-dao.ts'
import type {
  DocumentDao,
  DocumentRecord,
  HistoryEntryRecord,
  MovedCursor,
  NewDepths,
  NewStrokes,
  RecordedChange,
} from '../document-dao.ts'
import {
  paintingHeads,
  reachableStrokeIds,
} from '../../painting/stroke-records.ts'
import type { StrokeRecord } from '../../painting/stroke-records.ts'
import { depthDigests } from '../../portrait/depth-records.ts'
import { placeAt } from '@/lib/place-at'
import type { MemoryStore } from './store.ts'

const MISSING = 'That image does not exist.'

export class MemoryDocumentDao implements DocumentDao {
  readonly #store: MemoryStore

  constructor(store: MemoryStore) {
    this.#store = store
  }

  #current(id: string, expectedRevision: number): DocumentRecord {
    const document = this.#store.documents.get(id)
    if (document === undefined) throw new NotFoundError(MISSING)
    if (document.revision !== expectedRevision)
      throw new ConflictError(STALE_DOCUMENT_MESSAGE, { code: 'out_of_date' })
    return document
  }

  #save(document: DocumentRecord, operandSourceIds: string[]): DocumentRecord {
    this.#store.documents.set(document.id, document)
    this.#store.operands.set(document.id, new Set(operandSourceIds))
    this.#linkLuts(document)
    return document
  }

  /** The document's strokes with \`added\` stored (one already stored is left as it was), and those nothing reaches dropped; refused when the owner would keep more than \`byteLimit\` bytes. */
  #paintedWith(
    document: DocumentRecord,
    entries: ReadonlyArray<HistoryEntryRecord>,
    added: NewStrokes,
  ): Map<string, StrokeRecord> {
    const strokes = new Map(this.#store.strokes.get(document.id))
    for (const record of added.strokes) {
      if (!strokes.has(record.id)) strokes.set(record.id, record)
    }
    const heads = paintingHeads([
      document.pipeline,
      entries.map((entry) => entry.patch),
    ])
    const reached = reachableStrokeIds([...strokes.values()], heads)
    const kept = new Map(
      [...strokes].filter(([strokeId]) => reached.has(strokeId)),
    )
    let bytes = 0
    for (const record of kept.values()) bytes += record.bytes
    for (const [documentId, others] of this.#store.strokes) {
      const owner = this.#store.documents.get(documentId)?.ownerId
      if (documentId === document.id || owner !== document.ownerId) continue
      for (const record of others.values()) bytes += record.bytes
    }
    if (bytes > added.byteLimit) throw new StrokeQuotaError(added.byteLimit)
    return kept
  }

  /** The document's depths with `added` stored, and those neither the pipeline nor `entries` names dropped; refused when the owner would keep more than `byteLimit` bytes. */
  #depthsWith(
    document: DocumentRecord,
    entries: ReadonlyArray<HistoryEntryRecord>,
    added: NewDepths,
  ): Map<string, Uint8Array> {
    const named = depthDigests([
      document.pipeline,
      entries.map((entry) => entry.patch),
    ])
    const depths = new Map<string, Uint8Array>()
    for (const [digest, png] of this.#store.depths.get(document.id) ?? [])
      if (named.has(digest)) depths.set(digest, png)
    for (const { digest, png } of added.depths)
      if (named.has(digest) && !depths.has(digest)) depths.set(digest, png)
    let bytes = 0
    for (const [documentId, kept] of this.#store.depths) {
      const owner = this.#store.documents.get(documentId)?.ownerId
      if (documentId === document.id || owner !== document.ownerId) continue
      for (const png of kept.values()) bytes += png.byteLength
    }
    for (const png of depths.values()) bytes += png.byteLength
    if (added.depths.length > 0 && bytes > added.byteLimit)
      throw new DepthQuotaError(added.byteLimit)
    return depths
  }

  async insert(
    document: DocumentRecord,
    sourceIds: string[],
    painted?: NewStrokes,
    depths?: NewDepths,
  ): Promise<void> {
    const strokes =
      painted === undefined
        ? new Map<string, StrokeRecord>()
        : this.#paintedWith(document, [], painted)
    const kept = this.#depthsWith(
      document,
      [],
      depths ?? { depths: [], byteLimit: Number.POSITIVE_INFINITY },
    )
    this.#store.strokes.set(document.id, strokes)
    this.#store.depths.set(document.id, kept)
    this.#store.documents.set(document.id, document)
    this.#store.documentOrder.unshift(document.id)
    this.#store.entries.set(document.id, [])
    this.#store.operands.set(document.id, new Set(sourceIds))
    this.#linkLuts(document)
  }

  async findById(id: string): Promise<DocumentRecord | null> {
    return this.#store.documents.get(id) ?? null
  }

  async listByOwner(ownerId: string): Promise<DocumentRecord[]> {
    const owned: DocumentRecord[] = []
    for (const id of this.#store.documentOrder) {
      const document = this.#store.documents.get(id)
      if (document?.ownerId === ownerId) owned.push(document)
    }
    return owned
  }

  async move(ownerId: string, id: string, index: number): Promise<void> {
    const order = this.#store.documentOrder
    const owned = (await this.listByOwner(ownerId)).map(({ id: own }) => own)
    if (!owned.includes(id)) throw new NotFoundError(MISSING)
    const moved = placeAt(owned, id, index)
    let next = 0
    this.#store.documentOrder = order.map((other) =>
      owned.includes(other) ? (moved[next++] ?? other) : other,
    )
  }

  async rename(id: string, name: string, now: string): Promise<DocumentRecord> {
    const document = this.#store.documents.get(id)
    if (document === undefined) throw new NotFoundError(MISSING)
    const renamed = { ...document, name, updatedAt: now }
    this.#store.documents.set(id, renamed)
    return renamed
  }

  async delete(id: string): Promise<void> {
    this.#store.documents.delete(id)
    this.#store.documentOrder = this.#store.documentOrder.filter(
      (other) => other !== id,
    )
    this.#store.entries.delete(id)
    this.#store.operands.delete(id)
    this.#store.documentLuts.delete(id)
    this.#store.strokes.delete(id)
    this.#store.depths.delete(id)
  }

  async applyChange(change: RecordedChange): Promise<DocumentRecord> {
    const document = this.#current(change.id, change.expectedRevision)
    const kept = (this.#store.entries.get(change.id) ?? []).filter(
      (entry) => entry.position < document.historyCursor,
    )
    const cursor = document.historyCursor + 1
    kept.push({
      documentId: change.id,
      position: document.historyCursor,
      patch: change.patch,
      createdAt: change.now,
    })
    const entries = kept.filter(
      (entry) => entry.position >= cursor - change.maxEntries,
    )
    const next: DocumentRecord = {
      ...document,
      pipeline: change.pipeline,
      revision: document.revision + 1,
      historyCursor: cursor,
      updatedAt: change.now,
    }
    const strokes = this.#paintedWith(
      next,
      entries,
      change.painted ?? { strokes: [], byteLimit: Number.POSITIVE_INFINITY },
    )
    const depths = this.#depthsWith(
      next,
      entries,
      change.depths ?? { depths: [], byteLimit: Number.POSITIVE_INFINITY },
    )
    this.#store.entries.set(change.id, entries)
    this.#store.strokes.set(change.id, strokes)
    this.#store.depths.set(change.id, depths)
    return this.#save(next, change.operandSourceIds)
  }

  async moveCursor(move: MovedCursor): Promise<DocumentRecord> {
    const document = this.#current(move.id, move.expectedRevision)
    return this.#save(
      {
        ...document,
        pipeline: move.pipeline,
        revision: document.revision + 1,
        historyCursor: move.cursor,
        updatedAt: move.now,
      },
      move.operandSourceIds,
    )
  }

  async findEntry(
    documentId: string,
    position: number,
  ): Promise<HistoryEntryRecord | null> {
    return (
      (this.#store.entries.get(documentId) ?? []).find(
        (entry) => entry.position === position,
      ) ?? null
    )
  }

  async listEntries(
    documentId: string,
    from: number,
    to: number,
  ): Promise<HistoryEntryRecord[]> {
    const listed: HistoryEntryRecord[] = []
    for (const entry of this.#store.entries.get(documentId) ?? []) {
      if (entry.position >= from && entry.position < to) listed.push(entry)
    }
    return listed.sort((a, b) => a.position - b.position)
  }

  #linkLuts({ id, pipeline }: DocumentRecord): void {
    this.#store.documentLuts.set(id, new Set(stepLutIds(pipeline.steps)))
  }

  async listByLut(lutId: string): Promise<DocumentRecord[]> {
    const using: DocumentRecord[] = []
    for (const [id, luts] of this.#store.documentLuts) {
      const document = this.#store.documents.get(id)
      if (document !== undefined && luts.has(lutId)) using.push(document)
    }
    return using.sort(
      (a, b) =>
        b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id),
    )
  }

  async listBySource(sourceId: string): Promise<DocumentRecord[]> {
    return [...this.#store.documents.values()]
      .filter(
        (document) =>
          this.#store.operands.get(document.id)?.has(sourceId) ?? false,
      )
      .sort(
        (a, b) =>
          b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id),
      )
  }

  async findStroke(
    documentId: string,
    id: string,
  ): Promise<StrokeRecord | null> {
    return this.#store.strokes.get(documentId)?.get(id) ?? null
  }

  async strokeChain(documentId: string, head: string): Promise<StrokeRecord[]> {
    const strokes = this.#store.strokes.get(documentId)
    if (strokes === undefined) return []
    const chain: StrokeRecord[] = []
    for (
      let at = strokes.get(head);
      at !== undefined;
      at = at.parentId === null ? undefined : strokes.get(at.parentId)
    ) {
      chain.push(at)
    }
    return chain.reverse()
  }

  async ownedStrokeChain(
    ownerId: string,
    head: string,
  ): Promise<StrokeRecord[]> {
    for (const document of await this.listByOwner(ownerId)) {
      const chain = await this.strokeChain(document.id, head)
      if (chain.length > 0) return chain
    }
    return []
  }

  async strokeBytes(ownerId: string): Promise<number> {
    let bytes = 0
    for (const document of await this.listByOwner(ownerId)) {
      for (const record of this.#store.strokes.get(document.id)?.values() ??
        []) {
        bytes += record.bytes
      }
    }
    return bytes
  }

  async findDepth(
    documentId: string,
    digest: string,
  ): Promise<Uint8Array | null> {
    return this.#store.depths.get(documentId)?.get(digest) ?? null
  }

  async ownedDepth(
    ownerId: string,
    digest: string,
  ): Promise<Uint8Array | null> {
    for (const document of await this.listByOwner(ownerId)) {
      const png = await this.findDepth(document.id, digest)
      if (png !== null) return png
    }
    return null
  }

  async ownsDepth(ownerId: string, digest: string): Promise<boolean> {
    return (await this.ownedDepth(ownerId, digest)) !== null
  }

  async depthBytes(ownerId: string): Promise<number> {
    let bytes = 0
    for (const document of await this.listByOwner(ownerId))
      for (const png of this.#store.depths.get(document.id)?.values() ?? [])
        bytes += png.byteLength
    return bytes
  }
}
