import { ConflictError } from '../../errors.ts'
import { LUT_IN_USE_MESSAGE, canUseLut, planStandardSync } from '../lut-dao.ts'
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
import { nameKey } from './name-key.ts'
import { pageItems } from './page-rows.ts'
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

  /** The LUTs of a list, in no order. */
  #asked({ ownerId, words, category, subcategory }: LutsAsked): LutRecord[] {
    return [...this.#store.luts.values()].filter((lut) => {
      const name = lut.name.toLowerCase()
      return (
        lut.ownerId === ownerId &&
        (category === undefined || lut.category === category) &&
        (subcategory === undefined || lut.subcategory === subcategory) &&
        words.every((word) => name.includes(word.toLowerCase()))
      )
    })
  }

  async listPage(
    asked: LutsAsked,
    order: LutOrder,
    request: PageRequest,
  ): Promise<LutListItem[]> {
    const items = this.#asked(asked).map((lut) => ({
      lut,
      key: order === 'name' ? nameKey(lut.name) : lut.createdAt,
    }))
    return pageItems(items, ({ lut, key }) => ({ key, id: lut.id }), request)
  }

  async count(asked: LutsAsked): Promise<number> {
    return this.#asked(asked).length
  }

  async matching(
    asked: LutsAsked,
    order: LutOrder,
    descending: boolean,
  ): Promise<string[]> {
    const limit = Number.MAX_SAFE_INTEGER
    const all = await this.listPage(asked, order, { limit, descending })
    return all.map(({ lut }) => lut.id)
  }

  async findUsable(
    userId: string,
    ids: ReadonlyArray<string>,
  ): Promise<LutRecord[]> {
    const found: LutRecord[] = []
    for (const id of new Set(ids)) {
      const lut = await this.findById(id)
      if (canUseLut(lut, userId)) found.push(lut)
    }
    return found
  }

  async heldHashes(
    ownerId: string,
    hashes: ReadonlyArray<string>,
  ): Promise<Set<string>> {
    const held = this.#asked({ ownerId, words: [] })
    return new Set(
      held
        .map(({ contentHash }) => contentHash)
        .filter((hash) => hashes.includes(hash)),
    )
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

  async deleteUnused(
    ownerId: string,
    ids: ReadonlyArray<string>,
  ): Promise<string[]> {
    const deleted: string[] = []
    for (const { id, ownerId: owner } of await this.findUsable(ownerId, ids)) {
      if (owner === null || this.#isUsed(id)) continue
      this.#store.luts.delete(id)
      deleted.push(id)
    }
    return deleted
  }

  async syncStandard(luts: ReadonlyArray<StandardLutRecord>): Promise<void> {
    const { added, changed, dropped } = planStandardSync(
      this.#asked({ ownerId: null, words: [] }),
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
