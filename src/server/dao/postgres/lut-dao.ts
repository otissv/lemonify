import type { Knex } from 'knex'

import { ConflictError, DataIntegrityError } from '../../errors.ts'
import { LUT_IN_USE_MESSAGE, planStandardSync } from '../lut-dao.ts'
import type {
  LutDao,
  LutListItem,
  LutOrder,
  LutRecord,
  LutsAsked,
  StandardLutRecord,
  UserLutRecord,
} from '../lut-dao.ts'
import type { PageRequest } from '../../lists/page.ts'
import { HOLDS_WORDS } from './holds-words.ts'
import { pageRows } from './page-rows.ts'
import { isForeignKeyViolation } from './postgres-errors.ts'
import { retryWhileLinked } from './retry-while-linked.ts'

type LutRow = {
  id: string
  owner_id: string | null
  category: string | null
  subcategory: string | null
  description: string | null
  content_hash: string
  name: string
  dimension: number
  size: number
  bytes: number
  created_at: string
}

const ORDER_COLUMNS: Readonly<Record<LutOrder, string>> = {
  createdAt: 'created_at',
  name: 'name_key',
}

function toRecord(row: LutRow): LutRecord {
  if (row.dimension !== 1 && row.dimension !== 3) {
    throw new DataIntegrityError('A saved LUT could not be read.')
  }
  return {
    id: row.id,
    ownerId: row.owner_id,
    category: row.category,
    subcategory: row.subcategory,
    description: row.description,
    contentHash: row.content_hash,
    name: row.name,
    dimension: row.dimension,
    size: row.size,
    bytes: Number(row.bytes),
    createdAt: row.created_at,
  }
}

/** Holds everything that takes the lock of this name to one transaction at a time. */
const TRANSACTION_LOCK = 'SELECT pg_advisory_xact_lock(hashtext(?))'
/** Every process that starts at once syncs the standard LUTs one after another. */
const SYNC_LOCK_NAME = 'lemonify-standard-luts'
/** A person's LUTs are added one after another, so the same file sent twice at once is still one LUT. */
const ADD_LOCK_NAME = 'lemonify-own-luts'
const SYNC_BATCH = 100

/** The columns the catalogue decides. */
function catalogueColumns(lut: StandardLutRecord): Omit<LutRow, 'created_at'> {
  return {
    id: lut.id,
    owner_id: null,
    category: lut.category,
    subcategory: lut.subcategory,
    description: lut.description,
    content_hash: lut.contentHash,
    name: lut.name,
    dimension: lut.dimension,
    size: lut.size,
    bytes: lut.bytes,
  }
}

export class PostgresLutDao implements LutDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async insert(
    lut: UserLutRecord,
  ): Promise<{ lut: LutRecord; created: boolean }> {
    return this.#database.transaction(async (trx) => {
      await trx.raw(TRANSACTION_LOCK, [`${ADD_LOCK_NAME}:${lut.ownerId}`])
      const existing: LutRow | undefined = await trx('luts')
        .where({
          owner_id: lut.ownerId,
          content_hash: lut.contentHash,
          name: lut.name,
        })
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .first()
      if (existing !== undefined) {
        return { lut: toRecord(existing), created: false }
      }
      await trx('luts').insert({
        id: lut.id,
        owner_id: lut.ownerId,
        content_hash: lut.contentHash,
        name: lut.name,
        dimension: lut.dimension,
        size: lut.size,
        bytes: lut.bytes,
        created_at: lut.createdAt,
      })
      return { lut, created: true }
    })
  }

  async findById(id: string): Promise<LutRecord | null> {
    const row: LutRow | undefined = await this.#database('luts')
      .where({ id })
      .first()
    return row === undefined ? null : toRecord(row)
  }

  #asked({
    ownerId,
    words,
    category,
    subcategory,
  }: LutsAsked): Knex.QueryBuilder {
    const query = this.#database('luts').where({ owner_id: ownerId })
    if (category !== undefined) query.where({ category })
    if (subcategory !== undefined) query.where({ subcategory })
    if (words.length > 0) {
      const wanted = words.map((word) => word.toLowerCase())
      query.whereRaw(HOLDS_WORDS, ['name', wanted])
    }
    return query
  }

  async listPage(
    asked: LutsAsked,
    order: LutOrder,
    request: PageRequest,
  ): Promise<LutListItem[]> {
    const key = ORDER_COLUMNS[order]
    const rows = await pageRows<LutRow & { key: string }>(
      this.#asked(asked).select('*').select({ key }),
      { key, id: 'id' },
      request,
    )
    return rows.map((row) => ({ lut: toRecord(row), key: row.key }))
  }

  async count(asked: LutsAsked): Promise<number> {
    const row = await this.#asked(asked).count({ count: '*' }).first()
    return Number(row?.count ?? 0)
  }

  async matching(
    asked: LutsAsked,
    order: LutOrder,
    descending: boolean,
  ): Promise<string[]> {
    const direction = descending ? 'desc' : 'asc'
    return this.#asked(asked)
      .orderBy(ORDER_COLUMNS[order], direction)
      .orderBy('id', direction)
      .pluck('id')
  }

  async findUsable(
    userId: string,
    ids: ReadonlyArray<string>,
  ): Promise<LutRecord[]> {
    const rows: LutRow[] = await this.#database('luts')
      .whereRaw('id = any(?::text[])', [[...ids]])
      .whereRaw('(owner_id is null or owner_id = ?)', [userId])
    return rows.map(toRecord)
  }

  async recipesUsing(
    ownerId: string,
    lutId: string,
  ): Promise<Array<Pick<LutRecord, 'id' | 'name'>>> {
    return this.#database('recipe_luts')
      .join('luts', 'luts.id', 'recipe_luts.recipe_lut_id')
      .where({
        'recipe_luts.owner_id': ownerId,
        'recipe_luts.lut_id': lutId,
      })
      .orderBy('luts.name_key', 'asc')
      .orderBy('luts.id', 'asc')
      .select('luts.id', 'luts.name')
  }

  async syncStandard(luts: ReadonlyArray<StandardLutRecord>): Promise<void> {
    await this.#database.transaction(async (transaction) => {
      await transaction.raw(TRANSACTION_LOCK, [SYNC_LOCK_NAME])
      const rows: LutRow[] = await transaction('luts').whereNull('owner_id')
      const { added, changed, dropped } = planStandardSync(
        rows.map(toRecord),
        luts,
      )
      if (dropped.length > 0) {
        await transaction('luts')
          .whereIn('id', dropped)
          .whereNotIn('id', transaction('document_luts').select('lut_id'))
          .whereNotIn('id', transaction('workflow_luts').select('lut_id'))
          .whereNotIn('id', transaction('recipe_luts').select('lut_id'))
          .whereNotIn('id', transaction('lut_recipes').select('lut_id'))
          .delete()
      }
      for (const lut of changed) {
        await transaction('luts')
          .where({ id: lut.id })
          .update(catalogueColumns(lut))
      }
      const inserts = added.map((lut) => ({
        ...catalogueColumns(lut),
        created_at: lut.createdAt,
      }))
      if (inserts.length > 0) {
        await transaction.batchInsert('luts', inserts, SYNC_BATCH)
      }
    })
  }

  async delete(id: string): Promise<void> {
    try {
      await this.#database('luts').where({ id }).delete()
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw new ConflictError(LUT_IN_USE_MESSAGE, { cause: error })
      }
      throw error
    }
  }

  async deleteUnused(
    ownerId: string,
    ids: ReadonlyArray<string>,
  ): Promise<string[]> {
    return retryWhileLinked(LUT_IN_USE_MESSAGE, async () => {
      const { rows } = await this.#database.raw<{
        rows: Array<{ id: string }>
      }>(
        `delete from luts l
         where l.owner_id = ? and l.id = any(?::text[])
           and not exists (select 1 from document_luts d where d.lut_id = l.id)
           and not exists (select 1 from workflow_luts w where w.lut_id = l.id)
           and not exists (select 1 from recipe_luts r where r.lut_id = l.id)
         returning l.id`,
        [ownerId, [...ids]],
      )
      return rows.map(({ id }) => id)
    })
  }

  async countByHash(contentHash: string): Promise<number> {
    const row = await this.#database('luts')
      .where({ content_hash: contentHash })
      .count({ count: '*' })
      .first()
    return Number(row?.count ?? 0)
  }
}
