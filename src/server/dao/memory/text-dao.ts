import type { SourceRecord } from '../source-dao.ts'
import type { OwnerWaiting, TextDao, TextRecord } from '../text-dao.ts'
import type { MemoryStore } from './store.ts'

function oldestFirst(a: SourceRecord, b: SourceRecord): number {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
}

export class MemoryTextDao implements TextDao {
  readonly #store: MemoryStore

  constructor(store: MemoryStore) {
    this.#store = store
  }

  async put(
    sourceId: string,
    script: string,
    text: string,
    at: string,
  ): Promise<boolean> {
    if (!this.#store.sources.has(sourceId)) return false
    this.#store.texts.set(sourceId, { sourceId, script, text, readAt: at })
    return true
  }

  async find(sourceId: string): Promise<TextRecord | null> {
    const kept = this.#store.texts.get(sourceId)
    return kept === undefined ? null : { ...kept }
  }

  async textsOf(ownerId: string): Promise<Map<string, string>> {
    const texts = new Map<string, string>()
    for (const source of this.#store.sources.values()) {
      if (source.ownerId !== ownerId) continue
      const text = this.#store.texts.get(source.id)?.text
      if (text !== undefined && text !== '') texts.set(source.id, text)
    }
    return texts
  }

  #waitingSources(ownerId: string, script: string): SourceRecord[] {
    const waiting: SourceRecord[] = []
    for (const source of this.#store.sources.values()) {
      if (source.ownerId !== ownerId) continue
      if (this.#store.texts.get(source.id)?.script === script) continue
      waiting.push(source)
    }
    return waiting.sort(oldestFirst)
  }

  async waiting(
    ownerId: string,
    script: string,
    limit: number,
  ): Promise<string[]> {
    const ids: string[] = []
    for (const source of this.#waitingSources(ownerId, script).slice(0, limit))
      ids.push(source.id)
    return ids
  }

  async countWaiting(ownerId: string, script: string): Promise<number> {
    return this.#waitingSources(ownerId, script).length
  }

  async ownersWaiting(defaultScript: string): Promise<OwnerWaiting[]> {
    const owners = new Map<string, string>()
    for (const source of this.#store.sources.values()) {
      if (owners.has(source.ownerId)) continue
      const script =
        this.#store.textScripts.get(source.ownerId) ?? defaultScript
      if (this.#store.texts.get(source.id)?.script !== script)
        owners.set(source.ownerId, script)
    }
    const waiting: OwnerWaiting[] = []
    for (const [ownerId, script] of owners) waiting.push({ ownerId, script })
    return waiting
  }

  async scriptOf(ownerId: string): Promise<string | null> {
    return this.#store.textScripts.get(ownerId) ?? null
  }

  async setScript(ownerId: string, script: string, _at: string): Promise<void> {
    this.#store.textScripts.set(ownerId, script)
  }
}
