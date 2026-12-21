import type { PictureScore, SearchDao } from '../search-dao.ts'
import type { SourceRecord } from '../source-dao.ts'
import type { MemoryStore } from './store.ts'

function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0
  for (const [index, value] of a.entries()) sum += value * (b[index] ?? 0)
  return sum
}

function oldestFirst(a: SourceRecord, b: SourceRecord): number {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
}

export class MemorySearchDao implements SearchDao {
  readonly #store: MemoryStore

  constructor(store: MemoryStore) {
    this.#store = store
  }

  async put(
    sourceId: string,
    model: string,
    numbers: Float32Array | null,
    _createdAt: string,
  ): Promise<boolean> {
    if (!this.#store.sources.has(sourceId)) return false
    const kept = this.#store.embeddings.get(sourceId) ?? new Map()
    if (!kept.has(model))
      kept.set(model, numbers === null ? null : numbers.slice())
    this.#store.embeddings.set(sourceId, kept)
    return true
  }

  async has(sourceId: string, model: string): Promise<boolean> {
    return this.#store.embeddings.get(sourceId)?.has(model) ?? false
  }

  async numbersOf(
    sourceId: string,
    model: string,
  ): Promise<Float32Array | null> {
    return this.#store.embeddings.get(sourceId)?.get(model)?.slice() ?? null
  }

  #waitingSources(ownerId: string | undefined, model: string): SourceRecord[] {
    const waiting: SourceRecord[] = []
    for (const source of this.#store.sources.values()) {
      if (ownerId !== undefined && source.ownerId !== ownerId) continue
      if (this.#store.embeddings.get(source.id)?.has(model)) continue
      waiting.push(source)
    }
    return waiting.sort(oldestFirst)
  }

  async waiting(
    ownerId: string,
    model: string,
    limit: number,
  ): Promise<string[]> {
    const ids: string[] = []
    for (const source of this.#waitingSources(ownerId, model).slice(0, limit))
      ids.push(source.id)
    return ids
  }

  async countWaiting(ownerId: string, model: string): Promise<number> {
    return this.#waitingSources(ownerId, model).length
  }

  async ownersWaiting(model: string): Promise<string[]> {
    const owners = new Set<string>()
    for (const source of this.#waitingSources(undefined, model))
      owners.add(source.ownerId)
    return [...owners]
  }

  async nearest(
    ownerId: string,
    model: string,
    numbers: Float32Array,
    limit: number,
    except?: string,
  ): Promise<PictureScore[]> {
    const scored: PictureScore[] = []
    for (const source of this.#store.sources.values()) {
      if (source.ownerId !== ownerId || source.id === except) continue
      const kept = this.#store.embeddings.get(source.id)?.get(model)
      if (kept === undefined || kept === null) continue
      scored.push({ sourceId: source.id, score: dot(numbers, kept) })
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, limit)
  }
}
