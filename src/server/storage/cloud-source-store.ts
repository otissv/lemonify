import { createReadStream } from 'node:fs'
import type { Readable } from 'node:stream'

import type {
  FileSourceStore,
  SourceStore,
  StagedUpload,
} from '../tools/source-store.ts'
import type { LocalCopies } from './local-copies.ts'

/** Uploaded images, or LUTs, kept in the cloud. An upload is staged on this server first, where it is checked. */
export class CloudSourceStore implements SourceStore {
  readonly #copies: LocalCopies
  readonly #kind: string
  /** The folder of this kind's local copies, which uploads are staged in. */
  readonly #staging: FileSourceStore

  constructor(copies: LocalCopies, kind: string, staging: FileSourceStore) {
    this.#copies = copies
    this.#kind = kind
    this.#staging = staging
  }

  async stage(
    body: AsyncIterable<Uint8Array>,
    maxBytes: number,
  ): Promise<StagedUpload> {
    const staged = await this.#staging.stage(body, maxBytes)
    return {
      ...staged,
      commit: () =>
        this.#copies.keep(this.#kind, staged.contentHash, staged.path),
    }
  }

  pathOf(contentHash: string): Promise<string> {
    return this.#copies.pathOf(this.#kind, contentHash)
  }

  async open(contentHash: string): Promise<Readable> {
    return createReadStream(await this.pathOf(contentHash))
  }

  remove(contentHash: string): Promise<void> {
    return this.#copies.remove(this.#kind, contentHash)
  }

  async list(): Promise<Array<{ contentHash: string; modifiedMs: number }>> {
    const files: Array<{ contentHash: string; modifiedMs: number }> = []
    for (const { key, modifiedMs } of await this.#copies.list(this.#kind)) {
      files.push({ contentHash: key, modifiedMs })
    }
    return files
  }

  removeStaleUploads(olderThanMs: number, nowMs: number): Promise<void> {
    return this.#staging.removeStaleUploads(olderThanMs, nowMs)
  }
}
