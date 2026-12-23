import { createReadStream } from 'node:fs'
import type { Readable } from 'node:stream'

import type { SourceStore, StagedUpload } from '../tools/source-store.ts'
import type { LocalCopies } from './local-copies.ts'
import type { UploadStaging } from './upload-staging.ts'

/** Uploaded images, or LUTs, kept in the cloud. An upload is staged on this server first, where it is checked. */
export class CloudSourceStore implements SourceStore {
  readonly #copies: LocalCopies
  readonly #kind: string
  readonly #staging: UploadStaging

  constructor(copies: LocalCopies, kind: string, staging: UploadStaging) {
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

  removeUnused(
    contentHash: string,
    isUsed: () => Promise<boolean>,
  ): Promise<boolean> {
    return this.#copies.removeUnused(this.#kind, contentHash, isUsed)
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
