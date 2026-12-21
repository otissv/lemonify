/**
 * The pixel work around an inpainting model such as LaMa (AI tools decisions
 * 16 to 20), shared by the server's engine and the browser's, so both fill
 * the same from the same area. One crop around the area, with a margin, is
 * scaled to the model's square; the area is blanked in it and marked in the
 * mask; and the model's colours are scaled back over the crop, showing only
 * where the area is.
 */
import { channelAt, tapsFor } from './matte.ts'

const RGBA = 4
const CHANNELS = 3
const BYTE_MAX = 255
const HALF = 0.5
/** How much wider than the area the crop is, so the model sees what is around it. */
const CONTEXT = 2

type Pixels = Uint8Array | Uint8ClampedArray

export interface PixelBox {
  left: number
  top: number
  width: number
  height: number
}

/** The model's square, and the smallest crop it is given, in the picture's pixels. */
export interface InpaintCropSpec {
  size: number
  minimum: number
}

/** The model's square, and the value its colours go up to. */
export interface InpaintOutputSpec {
  size: number
  max: number
}

/** The box around every pixel the area marks; undefined when it marks none. */
export function areaBounds(
  greys: Uint8Array,
  width: number,
  height: number,
): PixelBox | undefined {
  let left = width
  let top = height
  let right = -1
  let bottom = -1
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      if ((greys[y * width + x] ?? 0) === 0) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
    }
  if (right < 0) return undefined
  return { left, top, width: right - left + 1, height: bottom - top + 1 }
}

function span(
  start: number,
  length: number,
  side: number,
  limit: number,
): number[] {
  const size = Math.min(limit, side)
  const centred = Math.round(start + length / 2 - size / 2)
  return [Math.min(Math.max(0, centred), limit - size), size]
}

/** The crop the model fills (decision 20): a square twice the area across, at least `minimum`, centred on it and moved in to stay on the picture. */
export function inpaintCrop(
  area: PixelBox,
  picture: { width: number; height: number },
  spec: InpaintCropSpec,
): PixelBox {
  const side = Math.max(
    spec.minimum,
    Math.max(area.width, area.height) * CONTEXT,
  )
  const [left = 0, width = 0] = span(area.left, area.width, side, picture.width)
  const [top = 0, height = 0] = span(
    area.top,
    area.height,
    side,
    picture.height,
  )
  return { left, top, width, height }
}

/** For each cell of `count` across `length` pixels, the pixels it covers. */
function footprints(count: number, length: number): Array<[number, number]> {
  const cells: Array<[number, number]> = []
  for (let cell = 0; cell < count; cell += 1) {
    const from = Math.floor((cell * length) / count)
    const to = Math.max(from + 1, Math.ceil(((cell + 1) * length) / count))
    cells.push([from, Math.min(to, length)])
  }
  return cells
}

/** Whether any pixel of the crop under each cell of the square is in the area, so a thin stroke still shows when the crop is scaled down. */
function maskOf(
  greys: Uint8Array,
  pictureWidth: number,
  crop: PixelBox,
  size: number,
): Float32Array {
  const columns = footprints(size, crop.width)
  const rows = footprints(size, crop.height)
  const across = new Uint8Array(crop.height * size)
  for (let y = 0; y < crop.height; y += 1) {
    const row = (crop.top + y) * pictureWidth + crop.left
    for (const [cell, [from, to]] of columns.entries()) {
      for (let x = from; x < to; x += 1)
        if ((greys[row + x] ?? 0) > 0) {
          across[y * size + cell] = 1
          break
        }
    }
  }
  const mask = new Float32Array(size * size)
  for (const [cell, [from, to]] of rows.entries())
    for (let x = 0; x < size; x += 1)
      for (let y = from; y < to; y += 1)
        if (across[y * size + x] === 1) {
          mask[cell * size + x] = 1
          break
        }
  return mask
}

/** The model's input: the crop scaled to its square as RGB planes in 0 to 1, black where the area is, and the area as 1 in the mask. */
export function inpaintTensors(
  pixels: Pixels,
  pictureWidth: number,
  _pictureHeight: number,
  greys: Uint8Array,
  crop: PixelBox,
  size: number,
): { image: Float32Array; mask: Float32Array } {
  const mask = maskOf(greys, pictureWidth, crop, size)
  const plane = size * size
  const image = new Float32Array(CHANNELS * plane)
  const columns = tapsFor(size, crop.width)
  const rows = tapsFor(size, crop.height)
  for (let y = 0; y < size; y += 1) {
    const top = (crop.top + (rows.low[y] ?? 0)) * pictureWidth + crop.left
    const bottom = (crop.top + (rows.high[y] ?? 0)) * pictureWidth + crop.left
    const down = rows.weight[y] ?? 0
    for (let x = 0; x < size; x += 1) {
      if (mask[y * size + x] === 1) continue
      const left = columns.low[x] ?? 0
      const right = columns.high[x] ?? 0
      const across = columns.weight[x] ?? 0
      for (let channel = 0; channel < CHANNELS; channel += 1) {
        const upper =
          channelAt(pixels, (top + left) * RGBA, channel) * (1 - across) +
          channelAt(pixels, (top + right) * RGBA, channel) * across
        const lower =
          channelAt(pixels, (bottom + left) * RGBA, channel) * (1 - across) +
          channelAt(pixels, (bottom + right) * RGBA, channel) * across
        image[channel * plane + y * size + x] =
          upper * (1 - down) + lower * down
      }
    }
  }
  return { image, mask }
}

/** The plane's value at a point between its pixels, by bilinear blending, the point kept on the plane. */
export function sample(
  plane: Float32Array,
  size: number,
  x: number,
  y: number,
): number {
  const cx = Math.min(Math.max(x, 0), size - 1)
  const cy = Math.min(Math.max(y, 0), size - 1)
  const left = Math.floor(cx)
  const top = Math.floor(cy)
  const right = Math.min(left + 1, size - 1)
  const bottom = Math.min(top + 1, size - 1)
  const across = cx - left
  const down = cy - top
  const upper =
    (plane[top * size + left] ?? 0) * (1 - across) +
    (plane[top * size + right] ?? 0) * across
  const lower =
    (plane[bottom * size + left] ?? 0) * (1 - across) +
    (plane[bottom * size + right] ?? 0) * across
  return upper * (1 - down) + lower * down
}

/** A fill: RGBA over the crop, where the crop lies in the picture. */
export interface InpaintFill extends PixelBox {
  data: Uint8Array<ArrayBuffer>
}

/** The model's colours scaled back over the crop, opaque as the area is and transparent outside it. */
export function inpaintFill(
  output: Float32Array,
  crop: PixelBox,
  greys: Uint8Array,
  pictureWidth: number,
  spec: InpaintOutputSpec,
): InpaintFill {
  const { size, max } = spec
  const plane = size * size
  if (output.length !== CHANNELS * plane)
    throw new RangeError('The model gave a picture of an unexpected size.')
  const planes = [0, 1, 2].map((channel) =>
    output.subarray(channel * plane, (channel + 1) * plane),
  )
  const data = new Uint8Array(crop.width * crop.height * RGBA)
  const scaleX = size / crop.width
  const scaleY = size / crop.height
  for (let y = 0; y < crop.height; y += 1)
    for (let x = 0; x < crop.width; x += 1) {
      const at = (y * crop.width + x) * RGBA
      for (const [channel, values] of planes.entries()) {
        const value = sample(
          values,
          size,
          (x + HALF) * scaleX - HALF,
          (y + HALF) * scaleY - HALF,
        )
        data[at + channel] = Math.min(
          BYTE_MAX,
          Math.max(0, Math.round((value / max) * BYTE_MAX)),
        )
      }
      data[at + CHANNELS] =
        greys[(crop.top + y) * pictureWidth + crop.left + x] ?? 0
    }
  return { ...crop, data }
}
