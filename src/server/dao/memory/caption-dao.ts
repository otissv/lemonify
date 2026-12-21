import { CaptionAuthor } from '@/features/sources/caption'

import type { CaptionDao, CaptionRecord } from '../caption-dao.ts'
import type { SourceRecord } from '../source-dao.ts'
import type { MemoryStore } from './store.ts'

function oldestFirst(a: SourceRecord, b: SourceRecord): number {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
}

export class MemoryCaptionDao implements CaptionDao {
  readonly #store: MemoryStore

  constructor(store: MemoryStore) {
    this.#store = store
  }

  async putModel(
    sourceId: string,
    model: string,
    text: string | null,
    at: string,
  ): Promise<boolean> {
    if (!this.#store.sources.has(sourceId)) return false
    if (!this.#store.captions.has(sourceId))
      this.#store.captions.set(sourceId, {
        sourceId,
        text,
        writtenBy: CaptionAuthor.Model,
        model,
        updatedAt: at,
      })
    return true
  }

  async write(sourceId: string, text: string, at: string): Promise<boolean> {
    if (!this.#store.sources.has(sourceId)) return false
    this.#store.captions.set(sourceId, {
      sourceId,
      text,
      writtenBy: CaptionAuthor.Person,
      model: null,
      updatedAt: at,
    })
    return true
  }

  async find(sourceId: string): Promise<CaptionRecord | null> {
    const kept = this.#store.captions.get(sourceId)
    return kept === undefined ? null : { ...kept }
  }

  async textsOf(ownerId: string): Promise<Map<string, string>> {
    const texts = new Map<string, string>()
    for (const source of this.#store.sources.values()) {
      if (source.ownerId !== ownerId) continue
      const text = this.#store.captions.get(source.id)?.text
      if (text !== undefined && text !== null) texts.set(source.id, text)
    }
    return texts
  }

  #waitingSources(ownerId: string | undefined): SourceRecord[] {
    const waiting: SourceRecord[] = []
    for (const source of this.#store.sources.values()) {
      if (ownerId !== undefined && source.ownerId !== ownerId) continue
      if (this.#store.captions.has(source.id)) continue
      waiting.push(source)
    }
    return waiting.sort(oldestFirst)
  }

  async waiting(ownerId: string, limit: number): Promise<string[]> {
    const ids: string[] = []
    for (const source of this.#waitingSources(ownerId).slice(0, limit))
      ids.push(source.id)
    return ids
  }

  async countWaiting(ownerId: string): Promise<number> {
    return this.#waitingSources(ownerId).length
  }

  async ownersWaiting(): Promise<string[]> {
    const owners = new Set<string>()
    for (const source of this.#waitingSources(undefined))
      owners.add(source.ownerId)
    return [...owners]
  }
}
