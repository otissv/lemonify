import { once } from 'node:events'
import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'

import { LimitError } from '../errors.ts'
import type { StagedUpload } from '../tools/source-store.ts'

const INCOMING_DIRECTORY = '.incoming'
const BYTES_PER_MEGABYTE = 1024 * 1024

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

function tooLarge(maxBytes: number): LimitError {
  const megabytes = Math.max(1, Math.floor(maxBytes / BYTES_PER_MEGABYTE))
  return new LimitError(`The image is larger than the ${megabytes} MB limit.`)
}

/**
 * Where an upload is while it is checked: on this server, in a folder beside
 * the copies it will be one of, so keeping it is a rename.
 */
export class UploadStaging {
  readonly #root: string

  constructor(root: string) {
    this.#root = root
  }

  async removeStaleUploads(olderThanMs: number, nowMs: number): Promise<void> {
    const incoming = path.join(this.#root, INCOMING_DIRECTORY)
    let names: string[]
    try {
      names = await readdir(incoming)
    } catch (error) {
      if (isMissing(error)) return
      throw error
    }
    for (const name of names) {
      const file = path.join(incoming, name)
      try {
        const { mtimeMs } = await stat(file)
        if (nowMs - mtimeMs > olderThanMs) await rm(file, { force: true })
      } catch (error) {
        // An upload that ended since the folder was read.
        if (!isMissing(error)) throw error
      }
    }
  }

  async stage(
    body: AsyncIterable<Uint8Array>,
    maxBytes: number,
  ): Promise<Omit<StagedUpload, 'commit'>> {
    const incoming = path.join(this.#root, INCOMING_DIRECTORY)
    await mkdir(incoming, { recursive: true })
    const partial = path.join(incoming, `${randomUUID()}.partial`)
    const { contentHash, bytes } = await this.#write(body, partial, maxBytes)
    return {
      contentHash,
      bytes,
      path: partial,
      discard: () => rm(partial, { force: true }),
    }
  }

  async #write(
    body: AsyncIterable<Uint8Array>,
    partial: string,
    maxBytes: number,
  ): Promise<{ contentHash: string; bytes: number }> {
    const hash = createHash('sha256')
    const out = createWriteStream(partial, { flags: 'wx', mode: 0o600 })
    let bytes = 0
    try {
      for await (const chunk of body) {
        bytes += chunk.byteLength
        if (bytes > maxBytes) throw tooLarge(maxBytes)
        hash.update(chunk)
        if (!out.write(chunk)) await once(out, 'drain')
      }
      await finish(out)
    } catch (error) {
      out.destroy()
      await rm(partial, { force: true })
      throw error
    }
    return { contentHash: hash.digest('hex'), bytes }
  }
}

function finish(stream: NodeJS.WritableStream): Promise<void> {
  return new Promise((resolve, reject) => {
    stream.once('error', reject)
    stream.end(() => resolve())
  })
}
