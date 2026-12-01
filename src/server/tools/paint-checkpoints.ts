import { readFile } from 'node:fs/promises'

import sharp from 'sharp'

import type { PaintCheckpoints, PaintRaster } from './paint-renderer.ts'
import { CHANNELS, fromRaw } from './raw-pixels.ts'
import { RenderKind } from './render-store.ts'
import type { RenderStore } from './render-store.ts'

/** The widest or tallest picture lossless WebP holds; a larger painting is drawn again each time rather than kept. */
export const MAX_CHECKPOINT_SIDE = 16_383

/**
 * Paint checkpoints kept in the render cache, as lossless WebP with every
 * pixel exact, so a checkpoint gives back the very pixels it was given. They
 * share the cache's room and are thrown away with it; a missing or damaged
 * one is only drawn again.
 */
export class FilePaintCheckpoints implements PaintCheckpoints {
  readonly #store: RenderStore

  constructor(store: RenderStore) {
    this.#store = store
  }

  async read(key: string): Promise<PaintRaster | undefined> {
    const file = await this.#store.find(RenderKind.PaintCheckpoint, key)
    const kept = await this.#store.size(RenderKind.PaintCheckpoint, key)
    if (
      file === undefined ||
      kept?.left === undefined ||
      kept.top === undefined
    )
      return undefined
    try {
      const { data, info } = await sharp(await readFile(file))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
      if (
        info.width !== kept.width ||
        info.height !== kept.height ||
        info.channels !== CHANNELS
      ) {
        return undefined
      }
      return {
        image: { data, width: info.width, height: info.height },
        left: kept.left,
        top: kept.top,
      }
    } catch {
      return undefined
    }
  }

  async write(key: string, raster: PaintRaster): Promise<void> {
    const { width, height } = raster.image
    if (width > MAX_CHECKPOINT_SIDE || height > MAX_CHECKPOINT_SIDE) return
    const target = await this.#store.reserve(RenderKind.PaintCheckpoint, key)
    try {
      await fromRaw(raster.image)
        .webp({ lossless: true, exact: true, effort: 1 })
        .toFile(target.partial)
      await this.#store.commit(target, {
        width,
        height,
        left: raster.left,
        top: raster.top,
      })
    } catch (error) {
      await this.#store.discard(target)
      throw error
    }
  }
}
