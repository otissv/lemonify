import type { Knex } from 'knex'

import { ConflictError, DataIntegrityError } from '../../errors.ts'
import { SOURCE_IN_USE_MESSAGE } from '../source-dao.ts'
import { isDescending } from '@/features/sources/image-requests'
import type { ImageSort } from '@/features/sources/image-requests'
import { MatchedBy } from '@/features/sources/search-match'
import type { PageRequest } from '../../lists/page.ts'
import type {
  SourceDao,
  SourceListItem,
  SourceRecord,
  WordMatch,
} from '../source-dao.ts'
import { pageRows } from './page-rows.ts'
import { isForeignKeyViolation } from './postgres-errors.ts'

type SourceRow = {
  id: string
  owner_id: string
  content_hash: string
  file_name: string
  media_type: string
  bytes: number
  width: number
  height: number
  created_at: string
}

const DELETE_ATTEMPTS = 5

/** Whether a column holds every one of the words; one with nothing in it holds none. */
const HOLDS_WORDS = `(
  select coalesce(bool_and(strpos(lower(coalesce(??, '')), word) > 0), true)
  from unnest(?::text[]) as word
)`

const SORT_COLUMNS: Record<ImageSort, string> = {
  newest: 'created_at',
  oldest: 'created_at',
  name: 'name_key',
  largest: 'bytes',
}

function toRecord(row: SourceRow): SourceRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    contentHash: row.content_hash,
    fileName: row.file_name,
    mediaType: row.media_type,
    bytes: row.bytes,
    width: row.width,
    height: row.height,
    createdAt: row.created_at,
  }
}

function toRow(record: SourceRecord): SourceRow {
  return {
    id: record.id,
    owner_id: record.ownerId,
    content_hash: record.contentHash,
    file_name: record.fileName,
    media_type: record.mediaType,
    bytes: record.bytes,
    width: record.width,
    height: record.height,
    created_at: record.createdAt,
  }
}

export class PostgresSourceDao implements SourceDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  /** Two uploads of the same picture at once both end with the one row: the second insert does nothing and reads the first. */
  async insert(
    source: SourceRecord,
  ): Promise<{ source: SourceRecord; created: boolean }> {
    const inserted: Array<{ id: string }> = await this.#database('sources')
      .insert(toRow(source))
      .onConflict(['owner_id', 'content_hash'])
      .ignore()
      .returning('id')
    if (inserted.length === 1) return { source, created: true }
    const existing: SourceRow | undefined = await this.#database('sources')
      .where({ owner_id: source.ownerId, content_hash: source.contentHash })
      .first()
    if (existing === undefined) {
      throw new DataIntegrityError(
        'The picture was neither saved nor found; try the upload again.',
      )
    }
    return { source: toRecord(existing), created: false }
  }

  async findById(id: string): Promise<SourceRecord | null> {
    const row: SourceRow | undefined = await this.#database('sources')
      .where({ id })
      .first()
    return row === undefined ? null : toRecord(row)
  }

  async listPage(
    ownerId: string,
    sort: ImageSort,
    request: PageRequest,
  ): Promise<SourceListItem[]> {
    const key = SORT_COLUMNS[sort]
    const rows = await pageRows<SourceRow & { key: string | number }>(
      this.#database('sources')
        .select('*')
        .select({ key })
        .where({ owner_id: ownerId }),
      { key, id: 'id' },
      request,
    )
    return rows.map((row) => ({ source: toRecord(row), key: row.key }))
  }

  async findMany(
    ownerId: string,
    ids: ReadonlyArray<string>,
  ): Promise<SourceRecord[]> {
    const rows: SourceRow[] = await this.#database('sources')
      .where({ owner_id: ownerId })
      .whereRaw('id = any(?::text[])', [[...ids]])
    return rows.map(toRecord)
  }

  async heldHashes(
    ownerId: string,
    hashes: ReadonlyArray<string>,
  ): Promise<Set<string>> {
    const held: string[] = await this.#database('sources')
      .where({ owner_id: ownerId })
      .whereRaw('content_hash = any(?::text[])', [[...hashes]])
      .pluck('content_hash')
    return new Set(held)
  }

  async countByOwner(ownerId: string): Promise<number> {
    const row = await this.#database('sources')
      .where({ owner_id: ownerId })
      .count({ count: '*' })
      .first()
    return Number(row?.count ?? 0)
  }

  async matching(
    ownerId: string,
    words: ReadonlyArray<string>,
    sort: ImageSort,
  ): Promise<WordMatch[]> {
    const column = SORT_COLUMNS[sort]
    const direction = isDescending(sort) ? 'desc' : 'asc'
    const wanted = words.map((word) => word.toLowerCase())
    const { rows } = await this.#database.raw<{
      rows: Array<{ id: string; found_by: WordMatch['by'] }>
    }>(
      `select id, found_by from (
         select s.id, s.??,
           case
             when ${HOLDS_WORDS} then '${MatchedBy.Name}'
             when ${HOLDS_WORDS} then '${MatchedBy.Caption}'
             when ${HOLDS_WORDS} then '${MatchedBy.Text}'
           end as found_by
         from sources s
         left join source_captions c on c.source_id = s.id
         left join source_texts t on t.source_id = s.id
         where s.owner_id = ?
       ) matches
       where found_by is not null
       order by array_position(?::text[], found_by), ?? ${direction}, id ${direction}`,
      [
        column,
        's.file_name',
        wanted,
        'c.caption',
        wanted,
        't.text',
        wanted,
        ownerId,
        [MatchedBy.Name, MatchedBy.Caption, MatchedBy.Text],
        column,
      ],
    )
    return rows.map(({ id, found_by }) => ({ id, by: found_by }))
  }

  /**
   * A document or workflow may be given an image between the look at what uses
   * it and its delete, which then fails as a whole; the next try sees the use.
   */
  async deleteUnused(
    ownerId: string,
    ids: ReadonlyArray<string>,
  ): Promise<string[]> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.#deleteUnusedNow(ownerId, ids)
      } catch (error) {
        if (!isForeignKeyViolation(error)) throw error
        if (attempt === DELETE_ATTEMPTS) {
          throw new ConflictError(SOURCE_IN_USE_MESSAGE, { cause: error })
        }
      }
    }
  }

  async #deleteUnusedNow(
    ownerId: string,
    ids: ReadonlyArray<string>,
  ): Promise<string[]> {
    const { rows } = await this.#database.raw<{ rows: Array<{ id: string }> }>(
      `delete from sources s
       where s.owner_id = ? and s.id = any(?::text[])
         and not exists (select 1 from document_operands d where d.source_id = s.id)
         and not exists (select 1 from workflow_operands w where w.source_id = s.id)
       returning s.id`,
      [ownerId, [...ids]],
    )
    return rows.map(({ id }) => id)
  }

  async delete(id: string): Promise<void> {
    try {
      await this.#database('sources').where({ id }).delete()
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw new ConflictError(SOURCE_IN_USE_MESSAGE, { cause: error })
      }
      throw error
    }
  }

  async countByHash(contentHash: string): Promise<number> {
    const row = await this.#database('sources')
      .where({ content_hash: contentHash })
      .count({ count: '*' })
      .first()
    return Number(row?.count ?? 0)
  }
}
