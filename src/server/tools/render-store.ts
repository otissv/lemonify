import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import type { Readable } from 'node:stream'

import { z } from 'zod'

export enum RenderKind {
  /** A display-sized render of a Pipeline. */
  Preview = 'preview',
  /** A small render of a Pipeline up to one Step (48 px in the document step list). */
  Thumbnail = 'thumbnail',
  /** Under a workflow diagram node (~176 px wide at 2× density). */
  WorkflowNode = 'workflow-node',
  /** A painting as drawn after so many strokes, which the next render starts from (decision 16 of the painting to-do). Never served. */
  PaintCheckpoint = 'paint-checkpoint',
  /** An uploaded image or an AI result as the browser engines read it: upright and sRGB, at full size and every smaller level, as a tile pyramid (decisions 4 and 27 of the browser preview to-do). Served tile by tile by its own route. */
  PreviewCopy = 'preview-copy',
  /** A Pipeline's picture at full size as a tile pyramid, which the browser engines draw the steps after it on (decisions 5 and 27). Served tile by tile. */
  PreviewTiles = 'preview-tiles',
  /** An AI mask tool's matte, shown on the canvas while the person clicks (AI tools decision 13). Greys, the size of the pixel layer's own pixels, kept losslessly. */
  MaskPreview = 'mask-preview',
  /** A Portrait focus depth as the server's engine reads it, written from the document's own store (AI tools decision 40). A grey PNG; never served. */
  PortraitDepth = 'portrait-depth',
}

/** The kinds kept as tile pyramids rather than encoded pictures. */
const PYRAMID_KINDS: ReadonlySet<RenderKind> = new Set([
  RenderKind.PreviewCopy,
  RenderKind.PreviewTiles,
])

/** The kinds of render a page may fetch by kind and key; paint checkpoints are only for drawing, and preview copies have a route of their own that checks the image is the User's. */
export const SHOWN_RENDER_KINDS = [
  RenderKind.Preview,
  RenderKind.Thumbnail,
  RenderKind.WorkflowNode,
  RenderKind.MaskPreview,
] as const

export const RENDER_MEDIA_TYPE = 'image/webp'

const EXTENSION = '.webp'
const PYRAMID_EXTENSION = '.pyramid'
const PNG_EXTENSION = '.png'
const PARTIAL_SUFFIX = '.partial'
const SIZE_SUFFIX = '.size.json'
const SHARED_SUFFIX = '.shared'
const KEY_PATTERN = /^[0-9a-f]{64}$/

/** The size of the picture a render shows, before it was shrunk to be stored; for a paint checkpoint, also where its top left corner sits in the layer. */
export const RenderSizeSchema = z.strictObject({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  left: z.number().int().optional(),
  top: z.number().int().optional(),
})

export type RenderSize = z.output<typeof RenderSizeSchema>

export interface RenderTarget {
  kind: RenderKind
  key: string
  /** Where to write the render. */
  partial: string
  final: string
}

/**
 * Renders kept on disk, one per kind and key. It is a cache, not saved
 * work: anything in it can be made again from a Source and its steps, so it
 * may be emptied at any time.
 */
export interface RenderStore {
  /** The stored render for a key, or undefined; finding it counts as using it. */
  find(kind: RenderKind, key: string): Promise<string | undefined>
  /** Where to write a render for a key; pass the result to `commit` when done. Each call gets a file of its own, so two renders of the same key can be written at once. */
  reserve(kind: RenderKind, key: string): Promise<RenderTarget>
  /** Puts a written render in place, with the size of the picture it shows when that is known, and makes room if the cache is too big. */
  commit(target: RenderTarget, size?: RenderSize): Promise<string>
  /** The size of the picture a stored render shows, or undefined when none was kept or the record is damaged. */
  size(kind: RenderKind, key: string): Promise<RenderSize | undefined>
  /** Throws away a render that could not be finished. */
  discard(target: RenderTarget): Promise<void>
  /** A read stream of a stored render, for serving it. */
  open(kind: RenderKind, key: string): Readable
  /** Drops renders kept past their time, where the store does not make room by itself. */
  removeOld(): Promise<void>
}

/** Whether a key names a render: a SHA-256 hash in lowercase hexadecimal. */
export function isRenderKey(key: string): boolean {
  return KEY_PATTERN.test(key)
}

function extensionOf(kind: RenderKind): string {
  if (kind === RenderKind.PortraitDepth) return PNG_EXTENSION
  return PYRAMID_KINDS.has(kind) ? PYRAMID_EXTENSION : EXTENSION
}

/** The file beside a render that says it is a copy of one in the cloud, and since when. */
export function sharedMarkOf(render: string): string {
  return `${render}${SHARED_SUFFIX}`
}

function sizeFile(render: string): string {
  return `${render.slice(0, -path.extname(render).length)}${SIZE_SUFFIX}`
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

interface Entry {
  file: string
  size: number
  used: number
}

/**
 * A render is written beside its final name and renamed into place, so a
 * half-written one is never found, and the least recently used renders are
 * removed once the folder is over `maxBytes`.
 */
export class FileRenderStore implements RenderStore {
  readonly #directory: string
  readonly #maxBytes: number

  constructor(directory: string, maxBytes: number) {
    this.#directory = directory
    this.#maxBytes = maxBytes
  }

  #fileFor(kind: RenderKind, key: string): string {
    if (!isRenderKey(key)) {
      throw new TypeError('A render key is 64 lowercase hexadecimal digits.')
    }
    return path.join(this.#directory, kind, `${key}${extensionOf(kind)}`)
  }

  async find(kind: RenderKind, key: string): Promise<string | undefined> {
    const file = this.#fileFor(kind, key)
    try {
      const now = new Date()
      await utimes(file, now, now)
      return file
    } catch (error) {
      if (isMissing(error)) return undefined
      throw error
    }
  }

  async reserve(kind: RenderKind, key: string): Promise<RenderTarget> {
    const final = this.#fileFor(kind, key)
    await mkdir(path.dirname(final), { recursive: true })
    return {
      kind,
      key,
      partial: `${final}.${randomUUID()}${PARTIAL_SUFFIX}`,
      final,
    }
  }

  async commit(target: RenderTarget, size?: RenderSize): Promise<string> {
    const record = sizeFile(target.final)
    if (size === undefined) await rm(record, { force: true })
    else await writeFile(record, JSON.stringify(RenderSizeSchema.parse(size)))
    await rename(target.partial, target.final)
    await this.#prune(target.final)
    return target.final
  }

  async discard(target: RenderTarget): Promise<void> {
    await rm(target.partial, { force: true })
  }

  async size(kind: RenderKind, key: string): Promise<RenderSize | undefined> {
    let text: string
    try {
      text = await readFile(sizeFile(this.#fileFor(kind, key)), 'utf8')
    } catch (error) {
      if (isMissing(error)) return undefined
      throw error
    }
    try {
      const parsed = RenderSizeSchema.safeParse(JSON.parse(text))
      return parsed.success ? parsed.data : undefined
    } catch {
      return undefined
    }
  }

  open(kind: RenderKind, key: string): Readable {
    return createReadStream(this.#fileFor(kind, key))
  }

  /** Room is made as renders are stored. */
  async removeOld(): Promise<void> {}

  async #prune(keep: string): Promise<void> {
    const entries = await this.#entries()
    let total = 0
    for (const entry of entries) total += entry.size
    entries.sort((a, b) => a.used - b.used)
    for (const entry of entries) {
      if (total <= this.#maxBytes) return
      if (entry.file === keep) continue
      await rm(entry.file, { force: true })
      await rm(sizeFile(entry.file), { force: true })
      await rm(sharedMarkOf(entry.file), { force: true })
      total -= entry.size
    }
  }

  async #entries(): Promise<Array<Entry>> {
    const entries: Array<Entry> = []
    for (const kind of Object.values(RenderKind)) {
      const folder = path.join(this.#directory, kind)
      let names: Array<string>
      try {
        names = await readdir(folder)
      } catch (error) {
        if (isMissing(error)) continue
        throw error
      }
      for (const name of names) {
        if (!name.endsWith(extensionOf(kind))) continue
        const file = path.join(folder, name)
        const stats = await stat(file)
        entries.push({ file, size: stats.size, used: stats.mtimeMs })
      }
    }
    return entries
  }
}
