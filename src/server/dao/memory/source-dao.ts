import { ConflictError } from '../../errors.ts'
import { SOURCE_IN_USE_MESSAGE } from '../source-dao.ts'
import { isDescending } from '@/features/sources/image-requests'
import type { ImageSort } from '@/features/sources/image-requests'
import { MatchedBy } from '@/features/sources/search-match'
import type { PageRequest } from '../../lists/page.ts'
import type {
  SourceDao,
  SourceListItem,
  SourceRecord,
  WordMatch,
} from '../source-dao.ts'
import { pageItems } from './page-rows.ts'
import type { MemoryStore } from './store.ts'

const DIGITS = 20

function keyOf(source: SourceRecord, sort: ImageSort): string | number {
  if (sort === 'largest') return source.bytes
  if (sort !== 'name') return source.createdAt
  return source.fileName
    .toLowerCase()
    .replace(/\d+/g, (number) => number.padStart(DIGITS, '0'))
}

export class MemorySourceDao implements SourceDao {
  readonly #store: MemoryStore

  constructor(store: MemoryStore) {
    this.#store = store
  }

  async insert(
    source: SourceRecord,
  ): Promise<{ source: SourceRecord; created: boolean }> {
    for (const existing of this.#store.sources.values()) {
      if (
        existing.ownerId === source.ownerId &&
        existing.contentHash === source.contentHash
      ) {
        return { source: existing, created: false }
      }
    }
    this.#store.sources.set(source.id, source)
    return { source, created: true }
  }

  async findById(id: string): Promise<SourceRecord | null> {
    return this.#store.sources.get(id) ?? null
  }

  /** Newest first. */
  #ownedBy(ownerId: string): SourceRecord[] {
    return [...this.#store.sources.values()]
      .filter((source) => source.ownerId === ownerId)
      .sort(
        (a, b) =>
          b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
      )
  }

  async listPage(
    ownerId: string,
    sort: ImageSort,
    request: PageRequest,
  ): Promise<SourceListItem[]> {
    const items: SourceListItem[] = []
    for (const source of this.#ownedBy(ownerId)) {
      items.push({ source, key: keyOf(source, sort) })
    }
    return pageItems(
      items,
      ({ source, key }) => ({ key, id: source.id }),
      request,
    )
  }

  async findMany(
    ownerId: string,
    ids: ReadonlyArray<string>,
  ): Promise<SourceRecord[]> {
    const wanted = new Set(ids)
    const owned = this.#ownedBy(ownerId)
    return owned.filter(({ id }) => wanted.has(id))
  }

  async heldHashes(
    ownerId: string,
    hashes: ReadonlyArray<string>,
  ): Promise<Set<string>> {
    const owned = this.#ownedBy(ownerId).map(({ contentHash }) => contentHash)
    return new Set(owned.filter((hash) => hashes.includes(hash)))
  }

  async countByOwner(ownerId: string): Promise<number> {
    return this.#ownedBy(ownerId).length
  }

  async matching(
    ownerId: string,
    words: ReadonlyArray<string>,
    sort: ImageSort,
  ): Promise<WordMatch[]> {
    const ordered = await this.listPage(ownerId, sort, {
      limit: Number.MAX_SAFE_INTEGER,
      descending: isDescending(sort),
    })
    const { captions, texts } = this.#store
    const kept: Array<[WordMatch['by'], (source: SourceRecord) => string]> = [
      [MatchedBy.Name, ({ fileName }) => fileName],
      [MatchedBy.Caption, ({ id }) => captions.get(id)?.text ?? ''],
      [MatchedBy.Text, ({ id }) => texts.get(id)?.text ?? ''],
    ]
    const found = new Map<string, WordMatch>()
    for (const [by, textOf] of kept) {
      for (const { source } of ordered) {
        const text = textOf(source).toLowerCase()
        if (found.has(source.id)) continue
        if (!words.every((word) => text.includes(word.toLowerCase()))) continue
        found.set(source.id, { id: source.id, by })
      }
    }
    return [...found.values()]
  }

  async deleteUnused(
    ownerId: string,
    ids: ReadonlyArray<string>,
  ): Promise<string[]> {
    const deleted: string[] = []
    for (const { id } of await this.findMany(ownerId, ids)) {
      if (this.#isReferenced(id)) continue
      await this.delete(id)
      deleted.push(id)
    }
    return deleted
  }

  #isReferenced(sourceId: string): boolean {
    for (const operands of this.#store.operands.values()) {
      if (operands.has(sourceId)) return true
    }
    for (const operands of this.#store.workflowOperands.values()) {
      if (operands.has(sourceId)) return true
    }
    return false
  }

  async delete(id: string): Promise<void> {
    if (this.#isReferenced(id)) throw new ConflictError(SOURCE_IN_USE_MESSAGE)
    this.#store.sources.delete(id)
    this.#store.embeddings.delete(id)
    this.#store.captions.delete(id)
    this.#store.texts.delete(id)
  }

  async countByHash(contentHash: string): Promise<number> {
    let count = 0
    for (const source of this.#store.sources.values()) {
      if (source.contentHash === contentHash) count += 1
    }
    return count
  }
}
