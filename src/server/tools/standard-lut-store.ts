import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, rename, rm, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Readable } from 'node:stream'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'

import { DataIntegrityError } from '../errors.ts'
import type { SourceStore, StagedUpload } from './source-store.ts'

/** Project-relative folder of the shipped standard LUTs: each gzipped as it is stored, listed in its catalogue. */
export const STANDARD_LUTS_ROOT = 'standard-luts'

const gunzipped = promisify(gunzip)

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

const DAMAGED = 'A standard LUT shipped with Lemonify is damaged.'

/**
 * The LUT store, which also holds the standard LUTs: a shipped one is
 * unpacked into a folder on this server the first time it is asked for.
 */
export class StandardLutStore implements SourceStore {
  readonly #inner: SourceStore
  readonly #shipped: string
  readonly #unpacked: string
  /** The shipped file of each content hash, within the shipped folder. */
  readonly #files: ReadonlyMap<string, string>

  constructor(
    inner: SourceStore,
    shipped: string,
    files: ReadonlyMap<string, string>,
    unpacked: string,
  ) {
    this.#inner = inner
    this.#shipped = shipped
    this.#unpacked = unpacked
    this.#files = files
  }

  stage(
    body: AsyncIterable<Uint8Array>,
    maxBytes: number,
  ): Promise<StagedUpload> {
    return this.#inner.stage(body, maxBytes)
  }

  async pathOf(contentHash: string): Promise<string> {
    const shipped = this.#files.get(contentHash)
    if (shipped === undefined) return this.#inner.pathOf(contentHash)
    const file = path.join(this.#unpacked, contentHash)
    try {
      const now = new Date()
      await utimes(file, now, now)
    } catch (error) {
      if (!isMissing(error)) throw error
      await this.#unpack(contentHash, shipped, file)
    }
    return file
  }

  async open(contentHash: string): Promise<Readable> {
    return createReadStream(await this.pathOf(contentHash))
  }

  removeUnused(
    contentHash: string,
    isUsed: () => Promise<boolean>,
  ): Promise<boolean> {
    return this.#inner.removeUnused(contentHash, isUsed)
  }

  list(): Promise<Array<{ contentHash: string; modifiedMs: number }>> {
    return this.#inner.list()
  }

  removeStaleUploads(olderThanMs: number, nowMs: number): Promise<void> {
    return this.#inner.removeStaleUploads(olderThanMs, nowMs)
  }

  async #unpack(
    contentHash: string,
    shipped: string,
    file: string,
  ): Promise<void> {
    const bytes = await gunzipped(
      await readFile(path.join(this.#shipped, shipped)),
    )
    if (createHash('sha256').update(bytes).digest('hex') !== contentHash) {
      throw new DataIntegrityError(DAMAGED)
    }
    // Written aside and renamed, so another process never reads half a file.
    const aside = `${file}.${randomUUID()}.part`
    try {
      await writeFile(aside, bytes)
      await rename(aside, file)
    } finally {
      await rm(aside, { force: true })
    }
  }
}
