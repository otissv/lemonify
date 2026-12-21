import { MAX_BUCKET_RUNS } from '@/features/painting/area-runs'
import type { BucketArea } from '@/features/painting/area-runs'
import type { Box } from '@/features/painting/stroke-geometry'
import { polygonCoverage } from '@/features/painting/fill-coverage'

const CHANNELS = 4
const HALF = 0.5

/** A layer's own pixels at full size: RGBA rows, colour not premultiplied, with their top left corner at `left`, `top` in the layer's coordinates. */
export interface AreaPicture {
  data: Uint8Array
  width: number
  height: number
  left: number
  top: number
}

/** Where the bucket was used, in the layer's coordinates, and how it picks the pixels it fills. */
export interface BucketRequest {
  at: readonly [number, number]
  tolerance: number
  contiguous: boolean
}

/** Why an area cannot be found where it was asked for. */
export const BucketAreaProblem = {
  OffCanvas: 'off-canvas',
  TooDetailed: 'too-detailed',
} as const
export type BucketAreaProblem =
  (typeof BucketAreaProblem)[keyof typeof BucketAreaProblem]

export const BUCKET_OFF_CANVAS = 'The paint bucket was used off the canvas.'
export const BUCKET_TOO_DETAILED = `The area is too detailed to fill: it has more than ${MAX_BUCKET_RUNS.toLocaleString('en')} runs. Raise the tolerance or fill a smaller part.`
export const WAND_OFF_CANVAS = 'The magic wand was used off the canvas.'
export const WAND_TOO_DETAILED = `The area is too detailed to select: it has more than ${MAX_BUCKET_RUNS.toLocaleString('en')} runs. Lower the tolerance or select a smaller part.`

const BUCKET_MESSAGES: Readonly<Record<BucketAreaProblem, string>> = {
  [BucketAreaProblem.OffCanvas]: BUCKET_OFF_CANVAS,
  [BucketAreaProblem.TooDetailed]: BUCKET_TOO_DETAILED,
}

/** The area cannot be found where it was asked for: off the canvas, or too detailed to keep. Its message is the paint bucket's; the magic wand words it its own way from `problem`. */
export class BucketAreaError extends Error {
  override readonly name = 'BucketAreaError'

  constructor(readonly problem: BucketAreaProblem) {
    super(BUCKET_MESSAGES[problem])
  }
}

/** Reads the pixels of the part of the layer searched, transparent past the picture. */
class SearchedPixels {
  readonly width: number
  readonly height: number
  readonly #picture: AreaPicture | undefined
  readonly #box: Box

  constructor(picture: AreaPicture | undefined, box: Box) {
    this.#picture = picture
    this.#box = box
    this.width = box.right - box.left
    this.height = box.bottom - box.top
  }

  /** The largest difference on any channel between the pixel at `x`, `y` of the part searched and `colour`. */
  difference(x: number, y: number, colour: ReadonlyArray<number>): number {
    let largest = 0
    for (let channel = 0; channel < CHANNELS; channel += 1) {
      const value = this.#channelAt(x, y, channel)
      largest = Math.max(largest, Math.abs(value - (colour[channel] ?? 0)))
    }
    return largest
  }

  colourAt(x: number, y: number): number[] {
    const colour: number[] = []
    for (let channel = 0; channel < CHANNELS; channel += 1)
      colour.push(this.#channelAt(x, y, channel))
    return colour
  }

  #channelAt(x: number, y: number, channel: number): number {
    const picture = this.#picture
    if (picture === undefined) return 0
    const pictureX = x + this.#box.left - picture.left
    const pictureY = y + this.#box.top - picture.top
    const outside =
      pictureX < 0 ||
      pictureY < 0 ||
      pictureX >= picture.width ||
      pictureY >= picture.height
    if (outside) return 0
    const at = (pictureY * picture.width + pictureX) * CHANNELS + channel
    return picture.data[at] ?? 0
  }
}

/** Marks every pixel within the tolerance of `colour`, wherever it is. */
function markSimilar(
  pixels: SearchedPixels,
  colour: ReadonlyArray<number>,
  tolerance: number,
  within: Uint8Array | undefined,
): Uint8Array {
  const marked = new Uint8Array(pixels.width * pixels.height)
  for (let y = 0; y < pixels.height; y += 1) {
    for (let x = 0; x < pixels.width; x += 1) {
      const index = y * pixels.width + x
      if (within !== undefined && within[index] !== 1) continue
      if (pixels.difference(x, y, colour) <= tolerance) marked[index] = 1
    }
  }
  return marked
}

/** Marks the pixels within the tolerance of `colour` joined to the seed across their sides, a row's span at a time. */
function markJoined(
  pixels: SearchedPixels,
  seed: readonly [number, number],
  colour: ReadonlyArray<number>,
  tolerance: number,
  within: Uint8Array | undefined,
): Uint8Array {
  const { width, height } = pixels
  const marked = new Uint8Array(width * height)
  const fits = (x: number, y: number): boolean => {
    const index = y * width + x
    if (marked[index] !== 0) return false
    if (within !== undefined && within[index] !== 1) return false
    return pixels.difference(x, y, colour) <= tolerance
  }
  const waiting: Array<readonly [number, number]> = [seed]
  for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
    const [x, y] = next
    if (!fits(x, y)) continue
    let left = x
    while (left > 0 && fits(left - 1, y)) left -= 1
    let right = x
    while (right < width - 1 && fits(right + 1, y)) right += 1
    marked.fill(1, y * width + left, y * width + right + 1)
    for (const nextY of [y - 1, y + 1]) {
      if (nextY < 0 || nextY >= height) continue
      let inSpan = false
      for (let spanX = left; spanX <= right; spanX += 1) {
        const open = fits(spanX, nextY)
        if (open && !inSpan) waiting.push([spanX, nextY])
        inSpan = open
      }
    }
  }
  return marked
}

/** The marked pixels as runs by rows, in the layer's coordinates, refused past the cap. */
function packed(marked: Uint8Array, box: Box): BucketArea {
  const width = box.right - box.left
  const height = box.bottom - box.top
  const rows: number[][] = []
  let first: number | undefined
  let last = 0
  let runs = 0
  for (let y = 0; y < height; y += 1) {
    const row: number[] = []
    for (let x = 0; x < width; x += 1) {
      if (marked[y * width + x] !== 1) continue
      const start = x
      while (x + 1 < width && marked[y * width + x + 1] === 1) x += 1
      row.push(box.left + start, box.left + x + 1)
      runs += 1
      if (runs > MAX_BUCKET_RUNS)
        throw new BucketAreaError(BucketAreaProblem.TooDetailed)
    }
    rows.push(row)
    if (row.length > 0) {
      first ??= y
      last = y
    }
  }
  if (first === undefined) return { top: box.top, rows: [] }
  return { top: box.top + first, rows: rows.slice(first, last + 1) }
}

/**
 * The area a paint bucket fills (decisions 35 and 40 of the painting to-do):
 * the pixels of the part of the layer over the canvas, `box` in whole layer
 * pixels, whose every channel is within the tolerance of the pixel clicked,
 * either joined to it across their sides or anywhere. The picture is the
 * layer's own pixels at full size, painting and all; past it the layer is
 * transparent.
 */
export function findBucketArea(
  picture: AreaPicture | undefined,
  box: Box,
  request: BucketRequest,
  within?: Uint8Array,
): BucketArea {
  const pixels = new SearchedPixels(picture, box)
  const seedX = Math.floor(request.at[0]) - box.left
  const seedY = Math.floor(request.at[1]) - box.top
  if (
    seedX < 0 ||
    seedY < 0 ||
    seedX >= pixels.width ||
    seedY >= pixels.height
  ) {
    throw new BucketAreaError(BucketAreaProblem.OffCanvas)
  }
  if (within !== undefined && within[seedY * pixels.width + seedX] !== 1) {
    throw new BucketAreaError(BucketAreaProblem.OffCanvas)
  }
  const colour = pixels.colourAt(seedX, seedY)
  const marked = request.contiguous
    ? markJoined(pixels, [seedX, seedY], colour, request.tolerance, within)
    : markSimilar(pixels, colour, request.tolerance, within)
  return packed(marked, box)
}

/** The whole layer pixels over the canvas: the box around the clip, and which of its pixels have their middle inside the clip. */
function clipPixels(clip: ReadonlyArray<readonly [number, number]>): {
  box: Box
  within: Uint8Array
} {
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const [x, y] of clip) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  const box = {
    left: Math.floor(left),
    top: Math.floor(top),
    right: Math.ceil(right),
    bottom: Math.ceil(bottom),
  }
  const width = box.right - box.left
  const height = box.bottom - box.top
  const placed = clip.map(([x, y]): [number, number] => [
    x - box.left,
    y - box.top,
  ])
  const coverage = polygonCoverage(placed, width, height)
  const within = new Uint8Array(width * height)
  for (let index = 0; index < within.length; index += 1) {
    if ((coverage[index] ?? 0) >= HALF) within[index] = 1
  }
  return { box, within }
}

/**
 * The area a paint bucket fills on the part of the layer over the canvas,
 * given as the four corners of the canvas in the layer's coordinates, which
 * on a turned layer are not square to its pixels: only pixels at least half
 * inside it are searched and filled, so an area does not join round the
 * outside of the canvas.
 */
export function findBucketAreaWithin(
  picture: AreaPicture | undefined,
  clip: ReadonlyArray<readonly [number, number]>,
  request: BucketRequest,
): BucketArea {
  const { box, within } = clipPixels(clip)
  return findBucketArea(picture, box, request, within)
}
