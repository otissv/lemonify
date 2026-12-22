import type { Knex } from 'knex'

import { UnavailableError } from '../../errors.ts'
import type {
  IdempotencyDao,
  IdempotencyRecord,
  IdempotencyState,
} from '../idempotency-dao.ts'

type IdempotencyRow = {
  owner_id: string
  key: string
  fingerprint: string
  state: IdempotencyState
  /** The connection hands `jsonb` back as text. */
  answer: string | null
  created_at: string
}

/** A key can be deleted between finding it taken and reading it; then it is claimed again. */
const MAX_ATTEMPTS = 3

function toRecord(row: IdempotencyRow): IdempotencyRecord {
  return {
    ownerId: row.owner_id,
    key: row.key,
    fingerprint: row.fingerprint,
    state: row.state,
    answer: row.answer,
    createdAt: row.created_at,
  }
}

export class PostgresIdempotencyDao implements IdempotencyDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async claim(
    record: IdempotencyRecord,
    expiredBefore: string,
  ): Promise<IdempotencyRecord | null> {
    const { ownerId, key } = record
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const stored: Array<{ key: string }> = await this.#database(
        'idempotency_keys',
      )
        .insert({
          owner_id: ownerId,
          key,
          fingerprint: record.fingerprint,
          state: record.state,
          answer: record.answer,
          created_at: record.createdAt,
        })
        .onConflict(['owner_id', 'key'])
        .merge()
        .where('idempotency_keys.created_at', '<', expiredBefore)
        .returning('key')
      if (stored.length > 0) return null
      const held: IdempotencyRow | undefined = await this.#database(
        'idempotency_keys',
      )
        .where({ owner_id: ownerId, key })
        .first()
      if (held !== undefined) return toRecord(held)
    }
    throw new UnavailableError('The request could not be started. Try again.')
  }

  async settle(
    ownerId: string,
    key: string,
    { state, answer }: Pick<IdempotencyRecord, 'state' | 'answer'>,
  ): Promise<void> {
    await this.#database('idempotency_keys')
      .where({ owner_id: ownerId, key })
      .update({ state, answer })
  }

  async delete(ownerId: string, key: string): Promise<void> {
    await this.#database('idempotency_keys')
      .where({ owner_id: ownerId, key })
      .delete()
  }

  async deleteBefore(cutoff: string): Promise<number> {
    return this.#database('idempotency_keys')
      .where('created_at', '<', cutoff)
      .delete()
  }
}
