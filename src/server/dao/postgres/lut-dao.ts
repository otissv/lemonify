import type { Knex } from 'knex'

import { ConflictError, DataIntegrityError } from '../../errors.ts'
import { LUT_IN_USE_MESSAGE } from '../lut-dao.ts'
import type { LutDao, LutRecord } from '../lut-dao.ts'
import { isForeignKeyViolation } from './postgres-errors.ts'

type LutRow = {
  id: string
  owner_id: string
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
    contentHash: row.content_hash,
    name: row.name,
    dimension: row.dimension,
    size: row.size,
    bytes: Number(row.bytes),
    createdAt: row.created_at,
  }
}

export class PostgresLutDao implements LutDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async insert(lut: LutRecord): Promise<{ lut: LutRecord; created: boolean }> {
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
