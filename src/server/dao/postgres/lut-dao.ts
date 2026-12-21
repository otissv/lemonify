import type { Knex } from 'knex'

import { ConflictError, DataIntegrityError } from '../../errors.ts'
import { LUT_IN_USE_MESSAGE, planStandardSync } from '../lut-dao.ts'
import type {
  LutDao,
  LutRecord,
  LutShelf,
  StandardLutRecord,
  UserLutRecord,
} from '../lut-dao.ts'
import { isForeignKeyViolation } from './postgres-errors.ts'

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

/** Holds every process that starts at once to one sync at a time. */
const SYNC_LOCK = 'SELECT pg_advisory_xact_lock(hashtext(?))'
const SYNC_LOCK_NAME = 'lemonify-standard-luts'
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
    const inserted: Array<{ id: string }> = await this.#database('luts')
      .insert({
        id: lut.id,
        owner_id: lut.ownerId,
        content_hash: lut.contentHash,
        name: lut.name,
        dimension: lut.dimension,
        size: lut.size,
        bytes: lut.bytes,
        created_at: lut.createdAt,
      })
      .onConflict(['owner_id', 'content_hash'])
      .ignore()
      .returning('id')
    if (inserted.length === 1) return { lut, created: true }
    const existing: LutRow | undefined = await this.#database('luts')
      .where({ owner_id: lut.ownerId, content_hash: lut.contentHash })
      .first()
    if (existing === undefined) {
      throw new DataIntegrityError(
        'The LUT was neither saved nor found; try again.',
      )
    }
    return { lut: toRecord(existing), created: false }
  }

  async findById(id: string): Promise<LutRecord | null> {
    const row: LutRow | undefined = await this.#database('luts')
      .where({ id })
      .first()
    return row === undefined ? null : toRecord(row)
  }

  async listByOwner(ownerId: string): Promise<LutRecord[]> {
    const rows: LutRow[] = await this.#database('luts')
      .where({ owner_id: ownerId })
      .orderBy('created_at', 'desc')
      .orderBy('id', 'asc')
    return rows.map(toRecord)
  }

  async listStandard(): Promise<LutRecord[]> {
    const rows: LutRow[] = await this.#database('luts')
      .whereNull('owner_id')
      .orderBy('category', 'asc')
      .orderBy('name', 'asc')
    return rows.map(toRecord)
  }

  async listStandardPage(
    { category, subcategory }: LutShelf,
    after: string | undefined,
    limit: number,
  ): Promise<LutRecord[]> {
    const query = this.#database('luts')
      .whereNull('owner_id')
      .where({ category })
    if (subcategory !== undefined) query.where({ subcategory })
    if (after !== undefined) query.where('name', '>', after)
    const rows: LutRow[] = await query.orderBy('name', 'asc').limit(limit)
    return rows.map(toRecord)
  }

  async findStandardByHash(contentHash: string): Promise<LutRecord | null> {
    const row: LutRow | undefined = await this.#database('luts')
      .whereNull('owner_id')
      .where({ content_hash: contentHash })
      .first()
    return row === undefined ? null : toRecord(row)
  }

  async syncStandard(luts: ReadonlyArray<StandardLutRecord>): Promise<void> {
    await this.#database.transaction(async (transaction) => {
      await transaction.raw(SYNC_LOCK, [SYNC_LOCK_NAME])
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

  async countByHash(contentHash: string): Promise<number> {
    const row = await this.#database('luts')
      .where({ content_hash: contentHash })
      .count({ count: '*' })
      .first()
    return Number(row?.count ?? 0)
  }
}
