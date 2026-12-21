import type { MaskPixels } from '@/features/masks/mask-coverage'
import type { PictureLoader } from '@/features/documents/picture-loader'
import { levelGrid, tileRegion } from '@/lib/images/tile-pyramid'

const CHANNELS = 4
/** How many decoded mask images the browser keeps, the least recently used forgotten first. */
const KEPT_IMAGES = 8

/** A tile's pixels as RGBA rows, alpha not premultiplied. */
export type TilePixels = (bitmap: ImageBitmap) => Uint8ClampedArray

/** A tile read back through a 2D canvas, which is how a worker or page reads a bitmap's pixels. */
export function canvasPixels(bitmap: ImageBitmap): Uint8ClampedArray {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (context === null)
    throw new Error('The browser gave no 2D canvas to read a mask image with.')
  context.drawImage(bitmap, 0, 0)
  return context.getImageData(0, 0, bitmap.width, bitmap.height).data
}

/**
 * The library images masks read, decoded in the browser from their preview
 * copies' full-size tiles (masks decision 23), for the shared mask code,
 * which reads pixels on the CPU (decision 9). An image is read once for
 * every drawing that wants it, and the last few are kept.
 */
export class MaskImageLoader {
  readonly #kept = new Map<string, Promise<MaskPixels>>()

  constructor(
    private readonly pictures: PictureLoader,
    private readonly tilePixels: TilePixels = canvasPixels,
  ) {}

  /** The image's pixels; the read goes on for others when `signal` aborts, and only this caller stops waiting. */
  pixels(path: string, signal: AbortSignal): Promise<MaskPixels> {
    if (signal.aborted) return Promise.reject(signal.reason)
    const known = this.#kept.get(path)
    if (known !== undefined) {
      this.#kept.delete(path)
      this.#kept.set(path, known)
      return known
    }
    const reading = this.#read(path, new AbortController().signal)
    this.#kept.set(path, reading)
    reading.catch(() => {
      if (this.#kept.get(path) === reading) this.#kept.delete(path)
    })
    for (const oldest of this.#kept.keys()) {
      if (this.#kept.size <= KEPT_IMAGES) break
      this.#kept.delete(oldest)
    }
    return reading
  }

  async #read(path: string, signal: AbortSignal): Promise<MaskPixels> {
    const size = await this.pictures.size(path, signal)
    const grid = levelGrid(size)
    const data = new Uint8Array(size.width * size.height * CHANNELS)
    const reads: Array<Promise<void>> = []
    for (let row = 0; row < grid.rows; row += 1)
      for (let column = 0; column < grid.columns; column += 1)
        reads.push(
          this.#tileInto(path, grid, column, row, data, size.width, signal),
        )
    await Promise.all(reads)
    return { width: size.width, height: size.height, data }
  }

  async #tileInto(
    path: string,
    grid: ReturnType<typeof levelGrid>,
    column: number,
    row: number,
    data: Uint8Array,
    width: number,
    signal: AbortSignal,
  ): Promise<void> {
    const region = tileRegion(grid, column, row)
    const bitmap = await this.pictures.tile(
      path,
      { level: 0, column, row },
      signal,
    )
    try {
      const pixels = this.tilePixels(bitmap)
      for (let y = 0; y < region.height; y += 1)
        data.set(
          pixels.subarray(
            y * region.width * CHANNELS,
            (y + 1) * region.width * CHANNELS,
          ),
          ((region.top + y) * width + region.left) * CHANNELS,
        )
    } finally {
      bitmap.close()
    }
  }
}

const LOADERS = new WeakMap<PictureLoader, MaskImageLoader>()

/** The mask images read through `pictures`, kept for every drawing that reads through it. */
export function maskImagesOf(pictures: PictureLoader): MaskImageLoader {
  const known = LOADERS.get(pictures)
  if (known !== undefined) return known
  const made = new MaskImageLoader(pictures)
  LOADERS.set(pictures, made)
  return made
}
