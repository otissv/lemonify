import type { Knex } from 'knex'
import { stepLutIds } from '@/features/luts/lut-ids'
import { linkLuts } from './lut-links.ts'
import { z } from 'zod'

import { HistoryPatchSchema } from '@/features/pipeline/document-change'
import { DocumentPipelineSchema } from '@/features/pipeline/input-layer-rules'
import {
  ConflictError,
  DataIntegrityError,
  NotFoundError,
} from '../../errors.ts'
import { STALE_DOCUMENT_MESSAGE, StrokeQuotaError } from '../document-dao.ts'
import { StrokeSchema } from '@/features/painting/stroke'
import type { StrokeRecord } from '../../painting/stroke-records.ts'
import {
  documentDepth,
  ownerDepth,
  ownerDepthBytes,
  ownerHasDepth,
  storeDepths,
} from './portrait-depths.ts'
import { originalSourceId } from '@/features/pipeline/pipeline'
import type { DocumentSummary } from '@/features/documents/document'
import type { PageRequest } from '../../lists/page.ts'
import {
  documentNames,
  documentPage,
  updateDocumentDetails,
} from './document-list.ts'
import type {
  DetailsChange,
  DocumentDao,
  DocumentListItem,
  DocumentListView,
  DocumentRecord,
  HistoryEntryRecord,
  MovedCursor,
  NewDepths,
  NewStrokes,
  RecordedChange,
} from '../document-dao.ts'

type DocumentRow = {
  id: string
  owner_id: string
  name: string
  pipeline: string
  revision: number
  details_revision: number
  history_cursor: number
  created_at: string
  updated_at: string
}

type StrokeRow = {
  id: string
  parent_id: string | null
  position: number
  /** The connection hands `jsonb` back as text, as it does a pipeline. */
  stroke: string
  bytes: number
  digest: string
}

const STROKE_COLUMNS = [
  'id',
  'parent_id',
  'position',
  'stroke',
  'bytes',
  'digest',
] as const

/** The newest strokes the pipeline and the Edit history name, and every stroke before them, by recursion over parent links. Everything else of the document is no longer reachable. */
const REACHABLE_STROKES = `
  with recursive heads as (
    select jsonb_path_query(pipeline, 'lax $.**.painting.head') #>> '{}' as id
      from documents where id = :documentId
    union
    select jsonb_path_query(patch, 'lax $.**.painting.head') #>> '{}'
      from history_entries where document_id = :documentId
  ), reached as (
    select s.id, s.parent_id from strokes s
      join heads h on h.id = s.id
      where s.document_id = :documentId
    union
    select s.id, s.parent_id from strokes s
      join reached r on s.id = r.parent_id
      where s.document_id = :documentId
  )
  delete from strokes
    where document_id = :documentId
    and id not in (select id from reached)`

/** The strokes from the first up to the head, found by recursion back through parent links. */
const CHAIN = `
  with recursive chain as (
    select * from strokes where document_id = :documentId and id = :head
    union all
    select s.* from strokes s
      join chain c on s.id = c.parent_id and s.document_id = c.document_id
  )
  select ${STROKE_COLUMNS.join(', ')} from chain order by position asc`

function toStroke(row: StrokeRow): StrokeRecord {
  const stroke = StrokeSchema.safeParse(parseJson(row.stroke))
  if (!stroke.success) {
    throw new DataIntegrityError(UNREADABLE_EDITS, { cause: stroke.error })
  }
  return {
    id: row.id,
    parentId: row.parent_id,
    position: row.position,
    stroke: stroke.data,
    bytes: row.bytes,
    digest: row.digest,
  }
}

/** Stores the strokes (one already stored is left as it was), drops what the document no longer reaches, and checks the owner's limit; a failed check rolls the whole transaction back. */
async function storeStrokes(
  trx: Knex.Transaction,
  documentId: string,
  ownerId: string,
  painted: NewStrokes,
): Promise<void> {
  if (painted.strokes.length > 0) {
    await trx('strokes')
      .insert(
        painted.strokes.map((record) => ({
          document_id: documentId,
          id: record.id,
          owner_id: ownerId,
          parent_id: record.parentId,
          position: record.position,
          stroke: JSON.stringify(record.stroke),
          bytes: record.bytes,
          digest: record.digest,
        })),
      )
      .onConflict(['document_id', 'id'])
      .ignore()
  }
  const held = await trx('strokes')
    .where({ document_id: documentId })
    .first(trx.raw('1 as held'))
  if (held === undefined) return
  await trx.raw(REACHABLE_STROKES, { documentId })
  if (painted.strokes.length === 0) return
  const used = await ownerStrokeBytes(trx, ownerId)
  if (used > painted.byteLimit) throw new StrokeQuotaError(painted.byteLimit)
}

const StrokeBytesSchema = z.object({
  total: z.union([z.string(), z.number()]).nullable(),
})

async function ownerStrokeBytes(
  database: Knex,
  ownerId: string,
): Promise<number> {
  const row = await database('strokes')
    .where({ owner_id: ownerId })
    .sum({ total: 'bytes' })
    .first()
  return Number(StrokeBytesSchema.parse(row).total ?? 0)
}

type EntryRow = {
  document_id: string
  position: number
  patch: string
  created_at: string
}

const MISSING = 'That image does not exist.'
const UNREADABLE_EDITS = 'The saved edits of this image could not be read.'

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new DataIntegrityError(UNREADABLE_EDITS, { cause: error })
  }
}

function toRecord(row: DocumentRow): DocumentRecord {
  const pipeline = DocumentPipelineSchema.safeParse(parseJson(row.pipeline))
  if (!pipeline.success) {
    throw new DataIntegrityError(UNREADABLE_EDITS, { cause: pipeline.error })
  }
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    pipeline: pipeline.data,
    revision: row.revision,
    detailsRevision: row.details_revision,
    historyCursor: row.history_cursor,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toEntry(row: EntryRow): HistoryEntryRecord {
  const patch = HistoryPatchSchema.safeParse(parseJson(row.patch))
  if (!patch.success) {
    throw new DataIntegrityError(UNREADABLE_EDITS, { cause: patch.error })
  }
  return {
    documentId: row.document_id,
    position: row.position,
    patch: patch.data,
    createdAt: row.created_at,
  }
}

/** Reads the row and locks it until the transaction ends, so a second change to it waits and then sees this one's revision. */
async function lockedRow(
  trx: Knex.Transaction,
  id: string,
  expectedRevision: number,
): Promise<DocumentRow> {
  const row: DocumentRow | undefined = await trx('documents')
    .where({ id })
    .forUpdate()
    .first()
  if (row === undefined) throw new NotFoundError(MISSING)
  if (row.revision !== expectedRevision)
    throw new ConflictError(STALE_DOCUMENT_MESSAGE, {
      code: 'out_of_date',
      field: 'revision',
    })
  return row
}

async function linkOperands(
  trx: Knex.Transaction,
  documentId: string,
  sourceIds: string[],
): Promise<void> {
  await trx('document_operands').where({ document_id: documentId }).delete()
  if (sourceIds.length === 0) return
  await trx('document_operands').insert(
    [...new Set(sourceIds)].map((sourceId) => ({
      document_id: documentId,
      source_id: sourceId,
    })),
  )
}

/** The place before the owner's first Document, so a new Document is listed first. */
async function firstPosition(
  trx: Knex.Transaction,
  ownerId: string,
): Promise<number> {
  const first: { lowest?: number | null } | undefined = await trx('documents')
    .where({ owner_id: ownerId })
    .min({ lowest: 'position' })
    .first()
  return first?.lowest == null ? 0 : first.lowest - 1
}

async function reload(
  trx: Knex.Transaction,
  id: string,
): Promise<DocumentRecord> {
  const row: DocumentRow | undefined = await trx('documents')
    .where({ id })
    .first()
  if (row === undefined) throw new NotFoundError(MISSING)
  return toRecord(row)
}

export class PostgresDocumentDao implements DocumentDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async insert(
    document: DocumentRecord,
    sourceIds: string[],
    painted?: NewStrokes,
    depths?: NewDepths,
  ): Promise<void> {
    await this.#database.transaction(async (trx) => {
      await trx('documents').insert({
        id: document.id,
        owner_id: document.ownerId,
        name: document.name,
        pipeline: JSON.stringify(document.pipeline),
        original_source_id: originalSourceId(document.pipeline) ?? null,
        revision: document.revision,
        details_revision: document.detailsRevision,
        history_cursor: document.historyCursor,
        created_at: document.createdAt,
        updated_at: document.updatedAt,
        position: await firstPosition(trx, document.ownerId),
      })
      await linkOperands(trx, document.id, sourceIds)
      await linkLuts(
        trx,
        'document',
        document.id,
        stepLutIds(document.pipeline.steps),
      )
      if (painted !== undefined) {
        await storeStrokes(trx, document.id, document.ownerId, painted)
      }
      if (depths !== undefined) {
        await storeDepths(trx, document.id, document.ownerId, depths)
      }
    })
  }

  async findById(id: string): Promise<DocumentRecord | null> {
    const row: DocumentRow | undefined = await this.#database('documents')
      .where({ id })
      .first()
    return row === undefined ? null : toRecord(row)
  }

  async listByOwner(ownerId: string): Promise<DocumentRecord[]> {
    const rows: DocumentRow[] = await this.#database('documents')
      .where({ owner_id: ownerId })
      .orderBy('position', 'asc')
      .orderBy('id', 'asc')
    return rows.map(toRecord)
  }

  listPage(
    ownerId: string,
    view: DocumentListView,
    request: PageRequest,
  ): Promise<DocumentListItem[]> {
    return documentPage(this.#database, ownerId, view, request)
  }

  listNames(ownerId: string): Promise<string[]> {
    return documentNames(this.#database, ownerId)
  }

  updateDetails(change: DetailsChange): Promise<DocumentSummary> {
    return updateDocumentDetails(this.#database, change)
  }

  async delete(id: string): Promise<void> {
    await this.#database('documents').where({ id }).delete()
  }

  applyChange(change: RecordedChange): Promise<DocumentRecord> {
    return this.#database.transaction(async (trx) => {
      const row = await lockedRow(trx, change.id, change.expectedRevision)
      await trx('history_entries')
        .where({ document_id: change.id })
        .andWhere('position', '>=', row.history_cursor)
        .delete()
      await trx('history_entries').insert({
        document_id: change.id,
        position: row.history_cursor,
        patch: JSON.stringify(change.patch),
        created_at: change.now,
      })
      const cursor = row.history_cursor + 1
      await trx('history_entries')
        .where({ document_id: change.id })
        .andWhere('position', '<', cursor - change.maxEntries)
        .delete()
      await linkOperands(trx, change.id, change.operandSourceIds)
      await linkLuts(
        trx,
        'document',
        change.id,
        stepLutIds(change.pipeline.steps),
      )
      await trx('documents')
        .where({ id: change.id })
        .update({
          pipeline: JSON.stringify(change.pipeline),
          original_source_id: originalSourceId(change.pipeline) ?? null,
          revision: row.revision + 1,
          history_cursor: cursor,
          updated_at: change.now,
        })
      await storeStrokes(
        trx,
        change.id,
        row.owner_id,
        change.painted ?? { strokes: [], byteLimit: Number.POSITIVE_INFINITY },
      )
      await storeDepths(
        trx,
        change.id,
        row.owner_id,
        change.depths ?? { depths: [], byteLimit: Number.POSITIVE_INFINITY },
      )
      return reload(trx, change.id)
    })
  }

  moveCursor(move: MovedCursor): Promise<DocumentRecord> {
    return this.#database.transaction(async (trx) => {
      const row = await lockedRow(trx, move.id, move.expectedRevision)
      await linkOperands(trx, move.id, move.operandSourceIds)
      await linkLuts(trx, 'document', move.id, stepLutIds(move.pipeline.steps))
      await trx('documents')
        .where({ id: move.id })
        .update({
          pipeline: JSON.stringify(move.pipeline),
          original_source_id: originalSourceId(move.pipeline) ?? null,
          revision: row.revision + 1,
          history_cursor: move.cursor,
          updated_at: move.now,
        })
      return reload(trx, move.id)
    })
  }

  async findEntry(
    documentId: string,
    position: number,
  ): Promise<HistoryEntryRecord | null> {
    const row: EntryRow | undefined = await this.#database('history_entries')
      .where({ document_id: documentId, position })
      .first()
    return row === undefined ? null : toEntry(row)
  }

  async listEntries(
    documentId: string,
    from: number,
    to: number,
  ): Promise<HistoryEntryRecord[]> {
    const rows: EntryRow[] = await this.#database('history_entries')
      .where({ document_id: documentId })
      .andWhere('position', '>=', from)
      .andWhere('position', '<', to)
      .orderBy('position', 'asc')
    return rows.map(toEntry)
  }

  async listBySource(sourceId: string): Promise<DocumentRecord[]> {
    const rows: DocumentRow[] = await this.#database('documents')
      .whereIn(
        'id',
        this.#database('document_operands')
          .where({ source_id: sourceId })
          .select('document_id'),
      )
      .orderBy('updated_at', 'desc')
      .orderBy('id', 'asc')
    return rows.map(toRecord)
  }

  async listByLut(lutId: string): Promise<DocumentRecord[]> {
    const rows: DocumentRow[] = await this.#database('documents')
      .whereIn(
        'id',
        this.#database('document_luts')
          .where({ lut_id: lutId })
          .select('document_id'),
      )
      .orderBy('updated_at', 'desc')
      .orderBy('id', 'asc')
    return rows.map(toRecord)
  }

  async findStroke(
    documentId: string,
    id: string,
  ): Promise<StrokeRecord | null> {
    const row: StrokeRow | undefined = await this.#database('strokes')
      .where({ document_id: documentId, id })
      .first(STROKE_COLUMNS)
    return row === undefined ? null : toStroke(row)
  }

  async strokeChain(documentId: string, head: string): Promise<StrokeRecord[]> {
    const result: { rows: StrokeRow[] } = await this.#database.raw(CHAIN, {
      documentId,
      head,
    })
    return result.rows.map(toStroke)
  }

  async ownedStrokeChain(
    ownerId: string,
    head: string,
  ): Promise<StrokeRecord[]> {
    const holder: { document_id: string } | undefined = await this.#database(
      'strokes',
    )
      .where({ owner_id: ownerId, id: head })
      .orderBy('document_id', 'asc')
      .first('document_id')
    if (holder === undefined) return []
    return this.strokeChain(holder.document_id, head)
  }

  strokeBytes(ownerId: string): Promise<number> {
    return ownerStrokeBytes(this.#database, ownerId)
  }

  findDepth(documentId: string, digest: string): Promise<Uint8Array | null> {
    return documentDepth(this.#database, documentId, digest)
  }

  ownedDepth(ownerId: string, digest: string): Promise<Uint8Array | null> {
    return ownerDepth(this.#database, ownerId, digest)
  }

  ownsDepth(ownerId: string, digest: string): Promise<boolean> {
    return ownerHasDepth(this.#database, ownerId, digest)
  }

  depthBytes(ownerId: string): Promise<number> {
    return ownerDepthBytes(this.#database, ownerId)
  }
}
