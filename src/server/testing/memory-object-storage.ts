import { readFile, writeFile } from 'node:fs/promises'

import type {
  FetchedObject,
  ObjectMetadata,
  ObjectStorage,
  StoredObject,
} from '../storage/object-storage.ts'

type Kept = FetchedObject & { bytes: Buffer }

/** Stands in for the bucket in tests of what is built on it, with nothing listening. */
export class MemoryObjectStorage implements ObjectStorage {
  readonly #objects = new Map<string, Kept>()

  async put(
    key: string,
    file: string,
    metadata: ObjectMetadata = {},
  ): Promise<void> {
    const bytes = await readFile(file)
    this.#objects.set(key, { bytes, metadata, modifiedMs: Date.now() })
  }

  async fetch(key: string, file: string): Promise<FetchedObject | undefined> {
    const kept = this.#objects.get(key)
    if (kept === undefined) return undefined
    await writeFile(file, kept.bytes)
    return { metadata: kept.metadata, modifiedMs: kept.modifiedMs }
  }

  async has(key: string): Promise<boolean> {
    return this.#objects.has(key)
  }

  async remove(key: string): Promise<void> {
    this.#objects.delete(key)
  }

  async *list(prefix: string): AsyncIterable<StoredObject> {
    for (const [key, { modifiedMs }] of this.#objects) {
      if (key.startsWith(prefix)) yield { key, modifiedMs }
    }
  }
}
