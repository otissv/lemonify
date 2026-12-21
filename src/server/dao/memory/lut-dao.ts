import { ConflictError } from '../../errors.ts'
import { LUT_IN_USE_MESSAGE, planStandardSync } from '../lut-dao.ts'
import type {
  LutDao,
  LutRecord,
  LutShelf,
  StandardLutRecord,
  UserLutRecord,
} from '../lut-dao.ts'
import type { MemoryStore } from './store.ts'

export class MemoryLutDao implements LutDao {
  readonly #store: MemoryStore

  constructor(store: MemoryStore) {
    this.#store = store
  }

  async insert(
    lut: UserLutRecord,
  ): Promise<{ lut: LutRecord; created: boolean }> {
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

  async listStandard(): Promise<LutRecord[]> {
    return [...this.#store.luts.values()]
      .filter((lut) => lut.ownerId === null)
      .sort(
        (a, b) =>
          String(a.category).localeCompare(String(b.category)) ||
          a.name.localeCompare(b.name, 'en'),
      )
  }

  async listStandardPage(
    { category, subcategory }: LutShelf,
    after: string | undefined,
    limit: number,
  ): Promise<LutRecord[]> {
    const page: LutRecord[] = []
    for (const lut of await this.listStandard()) {
      if (page.length === limit) break
      if (lut.category !== category) continue
      if (subcategory !== undefined && lut.subcategory !== subcategory) continue
      if (after === undefined || lut.name.localeCompare(after, 'en') > 0) {
        page.push(lut)
      }
    }
    return page
  }

  async findStandardByHash(contentHash: string): Promise<LutRecord | null> {
    for (const lut of this.#store.luts.values()) {
      if (lut.ownerId === null && lut.contentHash === contentHash) return lut
    }
    return null
  }

  async delete(id: string): Promise<void> {
    if (this.#isUsed(id)) throw new ConflictError(LUT_IN_USE_MESSAGE)
    this.#store.luts.delete(id)
  }

  async syncStandard(luts: ReadonlyArray<StandardLutRecord>): Promise<void> {
    const { added, changed, dropped } = planStandardSync(
      await this.listStandard(),
      luts,
    )
    for (const id of dropped) {
      if (!this.#isUsed(id)) this.#store.luts.delete(id)
    }
    for (const lut of [...changed, ...added]) this.#store.luts.set(lut.id, lut)
  }

  #isUsed(id: string): boolean {
    for (const links of [this.#store.documentLuts, this.#store.workflowLuts]) {
      for (const ids of links.values()) {
        if (ids.has(id)) return true
      }
    }
    return false
  }

  async countByHash(contentHash: string): Promise<number> {
    let count = 0
    for (const lut of this.#store.luts.values()) {
      if (lut.contentHash === contentHash) count += 1
    }
    return count
  }
}
