import type { IdempotencyDao, IdempotencyRecord } from '../idempotency-dao.ts'

function idOf(ownerId: string, key: string): string {
  return JSON.stringify([ownerId, key])
}

export class MemoryIdempotencyDao implements IdempotencyDao {
  readonly #records = new Map<string, IdempotencyRecord>()

  async claim(
    record: IdempotencyRecord,
    expiredBefore: string,
  ): Promise<IdempotencyRecord | null> {
    const id = idOf(record.ownerId, record.key)
    const held = this.#records.get(id)
    if (held !== undefined && held.createdAt >= expiredBefore) return held
    this.#records.set(id, record)
    return null
  }

  async settle(
    ownerId: string,
    key: string,
    end: Pick<IdempotencyRecord, 'state' | 'answer'>,
  ): Promise<void> {
    const id = idOf(ownerId, key)
    const held = this.#records.get(id)
    if (held !== undefined) this.#records.set(id, { ...held, ...end })
  }

  async delete(ownerId: string, key: string): Promise<void> {
    this.#records.delete(idOf(ownerId, key))
  }

  async deleteBefore(cutoff: string): Promise<number> {
    let deleted = 0
    for (const [id, { createdAt }] of this.#records) {
      if (createdAt >= cutoff) continue
      this.#records.delete(id)
      deleted += 1
    }
    return deleted
  }
}
