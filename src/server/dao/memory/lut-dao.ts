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
        existing.contentHash === lut.contentHash &&
        existing.name === lut.name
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

  async recipesUsing(
    ownerId: string,
    lutId: string,
  ): Promise<Array<Pick<LutRecord, 'id' | 'name'>>> {
    const using: Array<Pick<LutRecord, 'id' | 'name'>> = []
    for (const { recipe, usedLuts } of this.#store.recipes.values()) {
      if (recipe.ownerId !== ownerId || !usedLuts.has(lutId)) continue
      const lut = this.#store.luts.get(recipe.lutId)
      if (lut !== undefined) using.push({ id: lut.id, name: lut.name })
    }
    return using.sort(
      (a, b) =>
        nameKey(a.name).localeCompare(nameKey(b.name)) ||
        a.id.localeCompare(b.id),
    )
  }

  async delete(id: string): Promise<void> {
    if (this.#isUsed(id)) throw new ConflictError(LUT_IN_USE_MESSAGE)
    this.#forget(id)
  }

  /** Removes the LUT and every person's recipe of it. */
  #forget(id: string): void {
    this.#store.luts.delete(id)
    for (const [key, { recipe }] of this.#store.recipes) {
      if (recipe.lutId === id) this.#store.recipes.delete(key)
    }
  }

  async deleteUnused(
    ownerId: string,
    ids: ReadonlyArray<string>,
  ): Promise<string[]> {
    const deleted: string[] = []
    for (const { id, ownerId: owner } of await this.findUsable(ownerId, ids)) {
      if (owner === null || this.#isUsed(id)) continue
      this.#forget(id)
      deleted.push(id)
    }
    return deleted
  }

  async syncStandard(luts: ReadonlyArray<StandardLutRecord>): Promise<void> {
    const { added, changed, dropped } = planStandardSync(
      this.#asked({ ownerId: null, words: [] }),
      luts,
    )
    const edited = new Set<string>()
    for (const { recipe } of this.#store.recipes.values()) {
      edited.add(recipe.lutId)
    }
    for (const id of dropped) {
      if (!this.#isUsed(id) && !edited.has(id)) this.#store.luts.delete(id)
    }
    for (const lut of [...changed, ...added]) this.#store.luts.set(lut.id, lut)
  }

  #isUsed(id: string): boolean {
    for (const links of [this.#store.documentLuts, this.#store.workflowLuts]) {
      for (const ids of links.values()) {
        if (ids.has(id)) return true
      }
    }
    for (const { usedLuts } of this.#store.recipes.values()) {
      if (usedLuts.has(id)) return true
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
