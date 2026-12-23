import { randomUUID } from 'node:crypto'
import {
  copyFile,
  mkdir,
  readdir,
  rename,
  rm,
  stat,
  utimes,
} from 'node:fs/promises'
import path from 'node:path'

import { NotFoundError } from '../errors.ts'
import type { ObjectStorage, StoredObject } from './object-storage.ts'

const MINUTE_MS = 60_000
/** A file used this recently may still be open in a job, so it is never cleared away. */
const IN_USE_MS = 60 * MINUTE_MS
/** A copy unused this long goes, so a deleted image does not stay on the disk of a server that once read it. */
const UNUSED_MS = 7 * 24 * 60 * MINUTE_MS
const CLEAR_EVERY_MS = MINUTE_MS
const NAME = /^[0-9a-f]{64}$/
const MISSING_FILE = 'That file is no longer stored.'

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

export type LocalCopiesOptions = {
  objects: ObjectStorage
  /** The folder the copies are in; each kind of file has one of its own, named as in the storage. */
  directory: string
  kinds: ReadonlyArray<string>
  maxBytes: number
  now?: () => number
}

type Copy = { file: string; bytes: number; usedMs: number }

/**
 * This server's copies of files kept in the cloud, since the image tools open
 * files by their path. A file never changes under its name, so a copy is never
 * out of date. Several processes can share the folder: a copy is written aside
 * and renamed into place.
 */
export class LocalCopies {
  readonly #options: LocalCopiesOptions
  readonly #now: () => number
  readonly #fetching = new Map<string, Promise<boolean>>()
  #clearedMs = 0

  constructor(options: LocalCopiesOptions) {
    this.#options = options
    this.#now = options.now ?? Date.now
  }

  #fileOf(kind: string, name: string): string {
    if (!NAME.test(name)) {
      throw new TypeError('A file name is 64 lowercase hexadecimal digits.')
    }
    return path.join(this.#options.directory, kind, name)
  }

  /** Where the file is on this server, once it is; copied from the cloud when it is not here yet. */
  async pathOf(kind: string, name: string): Promise<string> {
    if (await this.has(kind, name)) return this.#fileOf(kind, name)
    throw new NotFoundError(MISSING_FILE)
  }

  /** Whether the file is stored; it is on this server when it is. */
  async has(kind: string, name: string): Promise<boolean> {
    const file = this.#fileOf(kind, name)
    if (await this.#use(file)) return true
    const key = `${kind}/${name}`
    const fetching = this.#fetching.get(key) ?? this.#fetch(key, file)
    this.#fetching.set(key, fetching)
    try {
      return await fetching
    } finally {
      this.#fetching.delete(key)
    }
  }

  /** Stores a finished file, moving it into place here. One already stored is kept, and this one dropped. */
  async keep(kind: string, name: string, file: string): Promise<void> {
    const { objects } = this.#options
    const final = this.#fileOf(kind, name)
    const key = `${kind}/${name}`
    if (await objects.has(key)) {
      await rm(file, { force: true })
      return
    }
    await objects.put(key, file)
    await mkdir(path.dirname(final), { recursive: true })
    await move(file, final)
    await this.#clear()
  }

  /**
   * Removes the file unless `isUsed`, and says whether it did. Whoever stores
   * a file says that it is used first, and then stores nothing when it is
   * there, so one that came to be used while it was removed is put back.
   */
  async removeUnused(
    kind: string,
    name: string,
    isUsed: () => Promise<boolean>,
  ): Promise<boolean> {
    if (await isUsed()) return false
    if (!(await this.has(kind, name))) return false
    const file = this.#fileOf(kind, name)
    const aside = `${file}.${randomUUID()}.partial`
    await copyFile(file, aside)
    try {
      await this.#options.objects.remove(`${kind}/${name}`)
      await rm(file, { force: true })
      if (!(await isUsed())) return true
      await this.keep(kind, name, aside)
      return false
    } finally {
      await rm(aside, { force: true })
    }
  }

  async list(kind: string): Promise<StoredObject[]> {
    const found: StoredObject[] = []
    const prefix = `${kind}/`
    for await (const { key, modifiedMs } of this.#options.objects.list(
      prefix,
    )) {
      const name = key.slice(prefix.length)
      if (NAME.test(name)) found.push({ key: name, modifiedMs })
    }
    return found
  }

  async #use(file: string): Promise<boolean> {
    try {
      const now = new Date(this.#now())
      await utimes(file, now, now)
      return true
    } catch (error) {
      if (isMissing(error)) return false
      throw error
    }
  }

  async #fetch(key: string, file: string): Promise<boolean> {
    await mkdir(path.dirname(file), { recursive: true })
    const partial = `${file}.${randomUUID()}.partial`
    const found = await this.#options.objects.fetch(key, partial)
    if (found === undefined) return false
    await rename(partial, file)
    await this.#use(file)
    await this.#clear()
    return true
  }

  /** Makes room, least recently used first, at most once a minute. */
  async #clear(): Promise<void> {
    const now = this.#now()
    if (now - this.#clearedMs < CLEAR_EVERY_MS) return
    this.#clearedMs = now
    const copies = await this.#copies()
    let total = 0
    for (const { bytes } of copies) total += bytes
    copies.sort((a, b) => a.usedMs - b.usedMs)
    for (const { file, bytes, usedMs } of copies) {
      const idle = now - usedMs
      if (idle < IN_USE_MS) return
      if (total <= this.#options.maxBytes && idle < UNUSED_MS) return
      await rm(file, { force: true })
      total -= bytes
    }
  }

  /** Partial files too, so one left by a process that died goes in time. */
  async #copies(): Promise<Copy[]> {
    const copies: Copy[] = []
    for (const kind of this.#options.kinds) {
      const folder = path.join(this.#options.directory, kind)
      for (const entry of await entriesOf(folder)) {
        const file = path.join(folder, entry)
        try {
          const { size, mtimeMs } = await stat(file)
          copies.push({ file, bytes: size, usedMs: mtimeMs })
        } catch (error) {
          if (!isMissing(error)) throw error
        }
      }
    }
    return copies
  }
}

async function entriesOf(folder: string): Promise<string[]> {
  try {
    const names: string[] = []
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (entry.isFile()) names.push(entry.name)
    }
    return names
  } catch (error) {
    if (isMissing(error)) return []
    throw error
  }
}

async function move(from: string, to: string): Promise<void> {
  try {
    await rename(from, to)
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EXDEV'))
      throw error
    const partial = `${to}.${randomUUID()}.partial`
    await copyFile(from, partial)
    await rename(partial, to)
    await rm(from, { force: true })
  }
}
