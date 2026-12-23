import type { Knex } from 'knex'

import type {
  DocumentPlace,
  DocumentSort,
  DocumentSummary,
} from '@/features/documents/document'

import { ConflictError, NotFoundError } from '../../errors.ts'
import type { PageRequest } from '../../lists/page.ts'
import { roomBetween } from '../../lists/room-between.ts'
import { STALE_DETAILS_MESSAGE } from '../document-dao.ts'
import type {
  DetailsChange,
  DocumentListItem,
  DocumentListView,
} from '../document-dao.ts'
import { containing } from './containing.ts'
import { pageRows } from './page-rows.ts'

const MISSING = 'That image does not exist.'
const MISSING_NEIGHBOUR = 'The document to put it beside does not exist.'

const SORT_COLUMNS: Record<DocumentSort, string> = {
  order: 'documents.position',
  changed: 'documents.updated_at',
  newest: 'documents.created_at',
  name: 'documents.name_key',
}

const SUMMARY_COLUMNS = {
  id: 'documents.id',
  name: 'documents.name',
  revision: 'documents.revision',
  details_revision: 'documents.details_revision',
  updated_at: 'documents.updated_at',
  source_id: 'sources.id',
  file_name: 'sources.file_name',
  media_type: 'sources.media_type',
  bytes: 'sources.bytes',
  width: 'sources.width',
  height: 'sources.height',
}

type SummaryRow = {
  id: string
  name: string
  revision: number
  details_revision: number
  updated_at: string
} & (
  | { source_id: null }
  | {
      source_id: string
      file_name: string
      media_type: string
      bytes: string | number
      width: number
      height: number
    }
)

type ListRow = SummaryRow & { key: string | number }

type PlacedRow = { id: string; position: number }

function toSummary(row: SummaryRow): DocumentSummary {
  return {
    id: row.id,
    name: row.name,
    source:
      row.source_id === null
        ? null
        : {
            id: row.source_id,
            fileName: row.file_name,
            mediaType: row.media_type,
            bytes: Number(row.bytes),
            width: row.width,
            height: row.height,
          },
    revision: row.revision,
    detailsRevision: row.details_revision,
    updatedAt: row.updated_at,
  }
}

function summaries(database: Knex): Knex.QueryBuilder {
  return database('documents')
    .leftJoin('sources', 'sources.id', 'documents.original_source_id')
    .select(SUMMARY_COLUMNS)
}

export async function documentPage(
  database: Knex,
  ownerId: string,
  { search, sort }: DocumentListView,
  request: PageRequest,
): Promise<DocumentListItem[]> {
  const key = SORT_COLUMNS[sort]
  const query = summaries(database)
    .select({ key })
    .where('documents.owner_id', ownerId)
  if (search !== '') {
    const pattern = containing(search)
    query.where((either) => {
      either
        .whereILike('documents.name', pattern)
        .orWhereILike('sources.file_name', pattern)
    })
  }
  const rows = await pageRows<ListRow>(
    query,
    { key, id: 'documents.id' },
    request,
  )
  const items: DocumentListItem[] = []
  for (const row of rows) items.push({ summary: toSummary(row), key: row.key })
  return items
}

export async function documentNames(
  database: Knex,
  ownerId: string,
): Promise<string[]> {
  return database('documents').where({ owner_id: ownerId }).pluck('name')
}

/** Numbers the owner's list from 0, in the order it is in. */
async function numberAgain(
  trx: Knex.Transaction,
  ownerId: string,
): Promise<void> {
  await trx.raw(
    `update documents set position = numbered.place
       from (select id, row_number() over (order by position, id) - 1 as place
               from documents where owner_id = ?) numbered
       where documents.id = numbered.id`,
    [ownerId],
  )
}

/** The Document on the other side of the gap beside `neighbour`, leaving out the one being moved. */
async function acrossFrom(
  trx: Knex.Transaction,
  ownerId: string,
  movedId: string,
  neighbour: PlacedRow,
  before: boolean,
): Promise<PlacedRow | undefined> {
  const direction = before ? 'desc' : 'asc'
  return trx('documents')
    .where({ owner_id: ownerId })
    .whereNot({ id: movedId })
    .whereRaw(`(position, id) ${before ? '<' : '>'} (?, ?)`, [
      neighbour.position,
      neighbour.id,
    ])
    .orderBy('position', direction)
    .orderBy('id', direction)
    .first('id', 'position')
}

async function placeOf(
  trx: Knex.Transaction,
  ownerId: string,
  movedId: string,
  place: DocumentPlace,
): Promise<number> {
  const before = 'before' in place
  const id = before ? place.before : place.after
  for (;;) {
    const neighbour: PlacedRow | undefined = await trx('documents')
      .where({ owner_id: ownerId, id })
      .first('id', 'position')
    if (neighbour === undefined) {
      throw new NotFoundError(MISSING_NEIGHBOUR, { field: 'place' })
    }
    if (id === movedId) return neighbour.position
    const other = await acrossFrom(trx, ownerId, movedId, neighbour, before)
    const found = before
      ? roomBetween(other?.position, neighbour.position)
      : roomBetween(neighbour.position, other?.position)
    if (found !== null) return found
    await numberAgain(trx, ownerId)
  }
}

export function updateDocumentDetails(
  database: Knex,
  { id, ownerId, expectedRevision, name, place, now }: DetailsChange,
): Promise<DocumentSummary> {
  return database.transaction(async (trx) => {
    const held: { details_revision: number } | undefined = await trx(
      'documents',
    )
      .where({ id, owner_id: ownerId })
      .forUpdate()
      .first('details_revision')
    if (held === undefined) throw new NotFoundError(MISSING)
    if (held.details_revision !== expectedRevision) {
      throw new ConflictError(STALE_DETAILS_MESSAGE, {
        code: 'out_of_date',
        field: 'detailsRevision',
      })
    }
    await trx('documents')
      .where({ id })
      .update({
        details_revision: expectedRevision + 1,
        ...(name === undefined ? {} : { name, updated_at: now }),
        ...(place === undefined
          ? {}
          : { position: await placeOf(trx, ownerId, id, place) }),
      })
    const row: SummaryRow | undefined = await summaries(trx)
      .where('documents.id', id)
      .first()
    if (row === undefined) throw new NotFoundError(MISSING)
    return toSummary(row)
  })
}
