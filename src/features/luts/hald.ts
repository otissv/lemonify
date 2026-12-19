import { LutFileError, MAX_3D_LUT_SIZE, checkedLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'

/** A Hald image's pixels, row by row: a grid of level squared points in level cubed by level cubed pixels. */
export interface HaldPixels {
  data: Uint8Array | Uint16Array
  width: number
  height: number
  channels: number
}

const MIN_LEVEL = 2
const MAX_LEVEL = Math.floor(Math.sqrt(MAX_3D_LUT_SIZE))
const RGB = 3
const MAX_16 = 65535

const NOT_HALD = `A Hald PNG is a square whose side is a level cubed, for a level of ${MIN_LEVEL} to ${MAX_LEVEL}, such as 512 by 512.`

/** The Hald level whose grid, level squared, is nearest to this size. A Hald image holds only square grid sizes. */
export function haldLevelFor(size: number): number {
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.round(Math.sqrt(size))))
}

function levelOf(side: number): number {
  const level = Math.round(Math.cbrt(side))
  if (level ** 3 !== side || level < MIN_LEVEL || level > MAX_LEVEL) {
    throw new LutFileError(NOT_HALD)
  }
  return level
}

export function lutFromHald(image: HaldPixels): Lut {
  const { data, width, height, channels } = image
  if (width !== height) throw new LutFileError(NOT_HALD)
  const size = levelOf(width) ** 2
  if (channels < RGB || data.length !== width * height * channels) {
    throw new LutFileError('A Hald PNG must be a colour image.')
  }
  const max = data instanceof Uint16Array ? MAX_16 : 255
  const values = new Float32Array(size ** 3 * RGB)
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    for (let channel = 0; channel < RGB; channel += 1) {
      values[pixel * RGB + channel] =
        (data[pixel * channels + channel] ?? 0) / max
    }
  }
  return checkedLut({
    dimension: 3,
    size,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    values,
  })
}

/** The LUT as 16-bit RGB pixels of a Hald image. Its size must be the square of a level, and its domain 0 to 1. */
export function lutToHald(lut: Lut): HaldPixels & { data: Uint16Array } {
  const level = Math.round(Math.sqrt(lut.size))
  if (lut.dimension !== 3 || level ** 2 !== lut.size || level > MAX_LEVEL) {
    throw new LutFileError('This LUT cannot be written as a Hald image.')
  }
  const side = level ** 3
  const data = new Uint16Array(side * side * RGB)
  for (let index = 0; index < data.length; index += 1) {
    const value = Math.min(1, Math.max(0, lut.values[index] ?? 0))
    data[index] = Math.round(value * MAX_16)
  }
  return { data, width: side, height: side, channels: RGB }
}
