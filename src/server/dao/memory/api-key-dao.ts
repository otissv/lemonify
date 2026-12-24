import type { ApiKeyDao, ApiKeyRecord } from '../api-key-dao.ts'

export class MemoryApiKeyDao implements ApiKeyDao {
  readonly #records = new Map<string, ApiKeyRecord>()

  async insert(record: ApiKeyRecord, most: number): Promise<boolean> {
    if (this.#ownedBy(record.ownerId).length >= most) return false
    this.#records.set(record.id, record)
    return true
  }

  async listByOwner(ownerId: string): Promise<ApiKeyRecord[]> {
    return this.#ownedBy(ownerId).sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
    )
  }

  async findByHash(tokenHash: string): Promise<ApiKeyRecord | null> {
    for (const record of this.#records.values()) {
      if (record.tokenHash === tokenHash) return record
    }
    return null
  }

  async markUsed(id: string, usedAt: string): Promise<void> {
    const record = this.#records.get(id)
    if (record === undefined) return
    this.#records.set(id, { ...record, lastUsedAt: usedAt })
  }

  async delete(ownerId: string, id: string): Promise<ApiKeyRecord | null> {
    const record = this.#records.get(id)
    if (record?.ownerId !== ownerId) return null
    this.#records.delete(id)
    return record
  }

  #ownedBy(ownerId: string): ApiKeyRecord[] {
    return [...this.#records.values()].filter(
      (record) => record.ownerId === ownerId,
    )
  }
}
