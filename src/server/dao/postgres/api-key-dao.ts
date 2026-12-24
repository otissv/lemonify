import type { Knex } from 'knex'

import type { KeyAccess } from '@/features/api-keys/api-key'

import type { ApiKeyDao, ApiKeyRecord } from '../api-key-dao.ts'

type ApiKeyRow = {
  id: string
  owner_id: string
  name: string
  access: KeyAccess
  token_hash: string
  start: string
  created_at: string
  last_used_at: string | null
}

function toRecord(row: ApiKeyRow): ApiKeyRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    access: row.access,
    tokenHash: row.token_hash,
    start: row.start,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  }
}

export class PostgresApiKeyDao implements ApiKeyDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  /** Holds the owner's row while it counts, so two at once are counted one after the other. */
  async insert(record: ApiKeyRecord, most: number): Promise<boolean> {
    return this.#database.transaction(async (trx) => {
      await trx('user')
        .where({ id: record.ownerId })
        .forNoKeyUpdate()
        .first('id')
      const held: Array<{ id: string }> = await trx('api_keys')
        .where({ owner_id: record.ownerId })
        .select('id')
      if (held.length >= most) return false
      await trx('api_keys').insert({
        id: record.id,
        owner_id: record.ownerId,
        name: record.name,
        access: record.access,
        token_hash: record.tokenHash,
        start: record.start,
        created_at: record.createdAt,
        last_used_at: record.lastUsedAt,
      })
      return true
    })
  }

  async listByOwner(ownerId: string): Promise<ApiKeyRecord[]> {
    const rows: ApiKeyRow[] = await this.#database('api_keys')
      .where({ owner_id: ownerId })
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
    return rows.map(toRecord)
  }

  async findByHash(tokenHash: string): Promise<ApiKeyRecord | null> {
    const row: ApiKeyRow | undefined = await this.#database('api_keys')
      .where({ token_hash: tokenHash })
      .first()
    return row === undefined ? null : toRecord(row)
  }

  async markUsed(id: string, usedAt: string): Promise<void> {
    await this.#database('api_keys')
      .where({ id })
      .update({ last_used_at: usedAt })
  }

  async delete(ownerId: string, id: string): Promise<ApiKeyRecord | null> {
    const deleted: ApiKeyRow[] = await this.#database('api_keys')
      .where({ owner_id: ownerId, id })
      .delete()
      .returning('*')
    const [row] = deleted
    return row === undefined ? null : toRecord(row)
  }
}
