import { ConflictError } from '../../errors.ts'
import { LUT_IN_USE_MESSAGE } from '../lut-dao.ts'
import type { LutDao, LutRecord } from '../lut-dao.ts'
import type { MemoryStore } from './store.ts'

export class MemoryLutDao implements LutDao {
  readonly #store: MemoryStore

  constructor(store: MemoryStore) {
    this.#store = store
  }

  async insert(lut: LutRecord): Promise<{ lut: LutRecord; created: boolean }> {
    for (const existing of this.#store.luts.values()) {
      if (
        existing.ownerId === lut.ownerId &&
        existing.contentHash === lut.contentHash
      ) {
        return { lut: existing, created: false }
      }
    }
    this.#store.luts.set(lut.id, lut)
    return { lut, created: true }
  }

  async findById(id: string): Promise<LutRecord | null> {
    return this.#store.luts.get(id) ?? null
  }

  async listByOwner(ownerId: string): Promise<LutRecord[]> {
    return [...this.#store.luts.values()]
      .filter((lut) => lut.ownerId === ownerId)
      .sort(
        (a, b) =>
          b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
      )
  }

  async delete(id: string): Promise<void> {
    for (const links of [this.#store.documentLuts, this.#store.workflowLuts]) {
      for (const ids of links.values()) {
        if (ids.has(id)) throw new ConflictError(LUT_IN_USE_MESSAGE)
      }
    }
    this.#store.luts.delete(id)
  }

  async countByHash(contentHash: string): Promise<number> {
    let count = 0
    for (const lut of this.#store.luts.values()) {
      if (lut.contentHash === contentHash) count += 1
    }
    return count
  }
}
