import { checkLutSize, identityLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'

const RGB = 3
const MAX_LEVEL = 255

/**
 * The 8-bit colours a LUT of `size` is worked out from: every combination of
 * the levels either side of each grid point, as an RGB picture with red
 * changing fastest. Pictures are 8-bit, so a grid point between two levels
 * is mixed from what both become.
 */
export interface BakeGrid {
  size: number
  levels: ReadonlyArray<number>
  pixels: Uint8Array
  width: number
  height: number
}

export function bakeGrid(size: number): BakeGrid {
  checkLutSize(3, size)
  const used = new Set<number>()
  for (let point = 0; point < size; point += 1) {
    const level = (point * MAX_LEVEL) / (size - 1)
    used.add(Math.floor(level))
    used.add(Math.ceil(level))
  }
  const levels = [...used].sort((a, b) => a - b)
  const count = levels.length
  const pixels = new Uint8Array(count ** 3 * RGB)
  let at = 0
  for (const blue of levels)
    for (const green of levels)
      for (const red of levels) {
        pixels[at] = red
        pixels[at + 1] = green
        pixels[at + 2] = blue
        at += RGB
      }
  return { size, levels, pixels, width: count * count, height: count }
}

/** Where a grid point falls among the levels: the two either side and the share of the upper one. */
interface Place {
  lower: number
  upper: number
  share: number
}

function placesOf({ size, levels }: BakeGrid): Place[] {
  const indexes = new Map(levels.map((level, index) => [level, index]))
  return Array.from({ length: size }, (_, point) => {
    const level = (point * MAX_LEVEL) / (size - 1)
    return {
      lower: indexes.get(Math.floor(level)) ?? 0,
      upper: indexes.get(Math.ceil(level)) ?? 0,
      share: level - Math.floor(level),
    }
  })
}

/** One output colour channel at a grid point, mixed from the eight pixels around it. */
function mixed(
  pixels: Uint8Array,
  count: number,
  [red, green, blue]: readonly [Place, Place, Place],
  channel: number,
): number {
  const at = (r: number, g: number, b: number): number =>
    pixels[(r + g * count + b * count * count) * RGB + channel] ?? 0
  const mix = (from: number, to: number, share: number): number =>
    from + (to - from) * share
  const face = (b: number): number =>
    mix(
      mix(
        at(red.lower, green.lower, b),
        at(red.upper, green.lower, b),
        red.share,
      ),
      mix(
        at(red.lower, green.upper, b),
        at(red.upper, green.upper, b),
        red.share,
      ),
      green.share,
    )
  return mix(face(blue.lower), face(blue.upper), blue.share)
}

/** The LUT of what the grid's pixels became, `output` being its RGB picture afterwards. */
export function bakedLut(grid: BakeGrid, output: Uint8Array): Lut {
  if (output.length !== grid.pixels.length) {
    throw new RangeError('The baked picture is not the size of its grid.')
  }
  const places = placesOf(grid)
  const lut = identityLut(grid.size)
  const count = grid.levels.length
  let at = 0
  for (const blue of places)
    for (const green of places)
      for (const red of places)
        for (let channel = 0; channel < RGB; channel += 1) {
          lut.values[at] =
            mixed(output, count, [red, green, blue], channel) / MAX_LEVEL
          at += 1
        }
  return lut
}
