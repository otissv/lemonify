import { stat, utimes, writeFile } from 'node:fs/promises'
import type { Readable } from 'node:stream'

import {
  RenderKind,
  RenderSizeSchema,
  sharedMarkOf,
} from '../tools/render-store.ts'
import type {
  FileRenderStore,
  RenderSize,
  RenderStore,
  RenderTarget,
} from '../tools/render-store.ts'
import type { ObjectMetadata, ObjectStorage } from './object-storage.ts'

const PREFIX = 'renders/'
const DAY_MS = 24 * 60 * 60 * 1000
/** A render is only a cache, so it is dropped from the cloud this long after it was made. */
export const RENDER_LIFE_MS = 30 * DAY_MS
/** A server stops using its copy well before the cloud's goes, so what one server finds every server can. */
const COPY_LIFE_MS = RENDER_LIFE_MS - 3 * DAY_MS

/** Kinds only the engine reads, which any server can make again from the database more easily than fetch. */
const LOCAL_KINDS: ReadonlySet<RenderKind> = new Set([
  RenderKind.PaintCheckpoint,
  RenderKind.PortraitDepth,
])

function metadataOf(size: RenderSize | undefined): ObjectMetadata {
  return size === undefined ? {} : { size: JSON.stringify(size) }
}

function sizeIn({ size }: ObjectMetadata): RenderSize | undefined {
  if (size === undefined) return undefined
  return RenderSizeSchema.parse(JSON.parse(size))
}

/**
 * Renders kept in the cloud, so a picture a worker made on one server can be
 * shown by another, with this server's copies in front. A mark beside each copy
 * holds when the cloud's was made.
 */
export class CloudRenderStore implements RenderStore {
  readonly #objects: ObjectStorage
  readonly #local: FileRenderStore
  readonly #now: () => number
  readonly #fetching = new Map<string, Promise<string | undefined>>()

  constructor(
    objects: ObjectStorage,
    local: FileRenderStore,
    now: () => number = Date.now,
  ) {
    this.#objects = objects
    this.#local = local
    this.#now = now
  }

  async find(kind: RenderKind, key: string): Promise<string | undefined> {
    const file = await this.#local.find(kind, key)
    if (LOCAL_KINDS.has(kind)) return file
    if (file !== undefined && (await this.#isCurrent(file))) return file
    const name = objectKey(kind, key)
    const fetching = this.#fetching.get(name) ?? this.#fetch(kind, key)
    this.#fetching.set(name, fetching)
    try {
      return await fetching
    } finally {
      this.#fetching.delete(name)
    }
  }

  reserve(kind: RenderKind, key: string): Promise<RenderTarget> {
    return this.#local.reserve(kind, key)
  }

  async commit(target: RenderTarget, size?: RenderSize): Promise<string> {
    const { kind, key, partial } = target
    if (LOCAL_KINDS.has(kind)) return this.#local.commit(target, size)
    await this.#objects.put(objectKey(kind, key), partial, metadataOf(size))
    return this.#place(target, size, this.#now())
  }

  size(kind: RenderKind, key: string): Promise<RenderSize | undefined> {
    return this.#local.size(kind, key)
  }

  discard(target: RenderTarget): Promise<void> {
    return this.#local.discard(target)
  }

  open(kind: RenderKind, key: string): Readable {
    return this.#local.open(kind, key)
  }

  async removeOld(): Promise<void> {
    const oldest = this.#now() - RENDER_LIFE_MS
    for await (const { key, modifiedMs } of this.#objects.list(PREFIX)) {
      if (modifiedMs < oldest) await this.#objects.remove(key)
    }
  }

  async #fetch(kind: RenderKind, key: string): Promise<string | undefined> {
    const target = await this.#local.reserve(kind, key)
    try {
      const found = await this.#objects.fetch(
        objectKey(kind, key),
        target.partial,
      )
      if (found === undefined) return undefined
      return await this.#place(target, sizeIn(found.metadata), found.modifiedMs)
    } catch (error) {
      await this.#local.discard(target)
      throw error
    }
  }

  async #place(
    target: RenderTarget,
    size: RenderSize | undefined,
    madeMs: number,
  ): Promise<string> {
    const file = await this.#local.commit(target, size)
    const mark = sharedMarkOf(file)
    await writeFile(mark, '')
    await utimes(mark, new Date(madeMs), new Date(madeMs))
    return file
  }

  async #isCurrent(file: string): Promise<boolean> {
    try {
      const { mtimeMs } = await stat(sharedMarkOf(file))
      return this.#now() - mtimeMs < COPY_LIFE_MS
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
        return false
      throw error
    }
  }
}

function objectKey(kind: RenderKind, key: string): string {
  return `${PREFIX}${kind}/${key}`
}
