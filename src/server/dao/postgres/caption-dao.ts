import type { Knex } from 'knex'
import { z } from 'zod'

import { CaptionAuthor } from '@/features/sources/caption'

import { DataIntegrityError } from '../../errors.ts'
import { CaptionWrite } from '../caption-dao.ts'
import type { CaptionDao, CaptionRecord } from '../caption-dao.ts'
import { isForeignKeyViolation } from './postgres-errors.ts'

const rowSchema = z.object({
  source_id: z.string(),
  caption: z.string().nullable(),
  written_by: z.enum(CaptionAuthor),
  model: z.string().nullable(),
  updated_at: z.iso.datetime({ offset: true }),
})

function recordOf(row: unknown): CaptionRecord {
  const parsed = rowSchema.safeParse(row)
  if (!parsed.success)
    throw new DataIntegrityError('A saved caption could not be read.')
  const { source_id, caption, written_by, model, updated_at } = parsed.data
  return {
    sourceId: source_id,
    text: caption,
    writtenBy: written_by,
    model,
    updatedAt: updated_at,
  }
}

/** Library pictures' captions in Postgres (AI tools decisions 85 to 91), deleted with the picture by its foreign key. */
export class PostgresCaptionDao implements CaptionDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async putModel(
    sourceId: string,
    model: string,
    text: string | null,
    at: string,
  ): Promise<boolean> {
    return this.#keep(
      `insert into source_captions (source_id, caption, written_by, model, updated_at)
       select s.id, ?, ?, ?, ? from sources s where s.id = ?
       on conflict (source_id) do nothing`,
      [text, CaptionAuthor.Model, model, at, sourceId],
      sourceId,
    )
  }

  async write(
    sourceId: string,
    text: string,
    at: string,
    expected: string | null,
  ): Promise<CaptionWrite> {
    const wrote = await this.#ran(
      `insert into source_captions as kept (source_id, caption, written_by, model, updated_at)
       select s.id, ?, ?, null, ? from sources s where s.id = ?
       on conflict (source_id) do update set
         caption = excluded.caption,
         written_by = excluded.written_by,
         model = null,
         updated_at = excluded.updated_at
       where (case when kept.written_by = ? then kept.updated_at end)
         is not distinct from ?::timestamptz
       returning kept.source_id`,
      [
        text,
        CaptionAuthor.Person,
        at,
        sourceId,
        CaptionAuthor.Person,
        expected,
      ],
    )
    if (wrote) return CaptionWrite.Written
    return (await this.find(sourceId)) === null
      ? CaptionWrite.Gone
      : CaptionWrite.OutOfDate
  }

  async find(sourceId: string): Promise<CaptionRecord | null> {
    const row: unknown = await this.#database('source_captions')
      .where({ source_id: sourceId })
      .first()
    return row === undefined ? null : recordOf(row)
  }

  #waitingQuery(): Knex.QueryBuilder {
    return this.#database('sources as s').whereNotExists(
      this.#database('source_captions as c')
        .select(this.#database.raw('1'))
        .whereRaw('c.source_id = s.id'),
    )
  }

  async waiting(ownerId: string, limit: number): Promise<string[]> {
    const rows: Array<{ id: string }> = await this.#waitingQuery()
      .where('s.owner_id', ownerId)
      .orderBy([
        { column: 's.created_at', order: 'asc' },
        { column: 's.id', order: 'asc' },
      ])
      .limit(limit)
      .select('s.id')
    return rows.map(({ id }) => id)
  }

  async countWaiting(ownerId: string): Promise<number> {
    const row = await this.#waitingQuery()
      .where('s.owner_id', ownerId)
      .count({ count: '*' })
      .first()
    return Number(row?.count ?? 0)
  }

  async ownersWaiting(): Promise<string[]> {
    const rows: Array<{ owner_id: string }> =
      await this.#waitingQuery().distinct('s.owner_id')
    return rows.map(({ owner_id }) => owner_id)
  }

  /** Runs an insert that gives the row it wrote, and says whether there was one; a picture deleted meanwhile has none. */
  async #ran(sql: string, bindings: Knex.RawBinding[]): Promise<boolean> {
    try {
      const { rows } = await this.#database.raw<{ rows: unknown[] }>(
        sql,
        bindings,
      )
      return rows.length > 0
    } catch (error) {
      if (isForeignKeyViolation(error)) return false
      throw error
    }
  }

  /** Runs an insert that names the picture, and says whether the picture now has a row. */
  async #keep(
    sql: string,
    bindings: Knex.RawBinding[],
    sourceId: string,
  ): Promise<boolean> {
    try {
      await this.#database.raw(sql, bindings)
    } catch (error) {
      if (isForeignKeyViolation(error)) return false
      throw error
    }
    return (await this.find(sourceId)) !== null
  }
}
