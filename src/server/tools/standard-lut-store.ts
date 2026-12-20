import { createHash, randomUUID } from 'node:crypto'
import {
  createReadStream,
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import type { Readable } from 'node:stream'
import { gunzipSync } from 'node:zlib'

import { DataIntegrityError } from '../errors.ts'
import type { SourceStore, StagedUpload } from './source-store.ts'

/** Project-relative folder of the shipped standard LUTs: each gzipped as it is stored, listed in its catalogue. */
export const STANDARD_LUTS_ROOT = 'standard-luts'

const DAMAGED = 'A standard LUT shipped with Lemonify is damaged.'

/**
 * The LUT store, which also holds the standard LUTs: a shipped one is
 * unpacked into the wrapped store the first time it is asked for.
 */
export class StandardLutStore implements SourceStore {
  readonly #inner: SourceStore
  readonly #shipped: string
  /** The shipped file of each content hash, within the shipped folder. */
  readonly #files: ReadonlyMap<string, string>

  constructor(
    inner: SourceStore,
    shipped: string,
    files: ReadonlyMap<string, string>,
  ) {
    this.#inner = inner
    this.#shipped = shipped
    this.#files = files
  }

  stage(
    body: AsyncIterable<Uint8Array>,
    maxBytes: number,
  ): Promise<StagedUpload> {
    return this.#inner.stage(body, maxBytes)
  }

  pathOf(contentHash: string): string {
    const file = this.#inner.pathOf(contentHash)
    if (!existsSync(file)) this.#unpack(contentHash, file)
    return file
  }

  open(contentHash: string): Readable {
    return createReadStream(this.pathOf(contentHash))
  }

  remove(contentHash: string): Promise<void> {
    return this.#inner.remove(contentHash)
  }

  list(): Promise<Array<{ contentHash: string; modifiedMs: number }>> {
    return this.#inner.list()
  }

  removeStaleUploads(olderThanMs: number, nowMs: number): Promise<void> {
    return this.#inner.removeStaleUploads(olderThanMs, nowMs)
  }

  /** Writes the stored form of a shipped LUT; does nothing when none is shipped under this hash. */
  #unpack(contentHash: string, file: string): void {
    const shipped = this.#files.get(contentHash)
    if (shipped === undefined) return
    const bytes = gunzipSync(readFileSync(path.join(this.#shipped, shipped)))
    if (createHash('sha256').update(bytes).digest('hex') !== contentHash) {
      throw new DataIntegrityError(DAMAGED)
    }
    // Written aside and renamed, so another process never reads half a file.
    const aside = `${file}.${randomUUID()}.part`
    try {
      writeFileSync(aside, bytes)
      renameSync(aside, file)
    } finally {
      rmSync(aside, { force: true })
    }
  }
}
