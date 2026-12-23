import { createReadStream } from 'node:fs'
import type { Readable } from 'node:stream'

import { contentKey } from '../tools/result-store.ts'
import type { ResultStore } from '../tools/result-store.ts'
import type { LocalCopies } from './local-copies.ts'

const KIND = 'results'

/** Results kept in the cloud. */
export class CloudResultStore implements ResultStore {
  readonly #copies: LocalCopies

  constructor(copies: LocalCopies) {
    this.#copies = copies
  }

  keep(file: string, key: string): Promise<void> {
    return this.#copies.keep(KIND, key, file)
  }

  contentKey(file: string): Promise<string> {
    return contentKey(file)
  }

  has(key: string): Promise<boolean> {
    return this.#copies.has(KIND, key)
  }

  pathOf(key: string): Promise<string> {
    return this.#copies.pathOf(KIND, key)
  }

  async open(key: string): Promise<Readable> {
    return createReadStream(await this.pathOf(key))
  }

  removeUnused(key: string, isUsed: () => Promise<boolean>): Promise<boolean> {
    return this.#copies.removeUnused(KIND, key, isUsed)
  }

  list(): Promise<Array<{ key: string; modifiedMs: number }>> {
    return this.#copies.list(KIND)
  }
}
