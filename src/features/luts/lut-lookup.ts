import type { Lut } from '@/features/luts/lut'

/** The colour space a LUT expects its input in, and gives its output in (LUT decision 8). */
export const LutInput = {
  Srgb: 'srgb',
  Linear: 'linear',
} as const
export type LutInput = (typeof LutInput)[keyof typeof LutInput]

const CHANNELS = [0, 1, 2] as const
const RGBA = 4

export function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

export function linearToSrgb(value: number): number {
  return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055
}

/** Where a value falls on the grid: 0 at the domain's minimum, size - 1 at its maximum, clamped to both. */
function gridPosition(lut: Lut, channel: 0 | 1 | 2, value: number): number {
  const low = lut.domainMin[channel]
  const share = (value - low) / (lut.domainMax[channel] - low)
  return Math.min(1, Math.max(0, share)) * (lut.size - 1)
}

/** A 1D LUT: each channel read off its own curve. */
function curve(
  lut: Lut,
  at: readonly number[],
  out: [number, number, number],
): void {
  for (const channel of CHANNELS) {
    const position = at[channel] ?? 0
    const lower = Math.min(Math.floor(position), lut.size - 2)
    const share = position - lower
    const from = lut.values[lower * 3 + channel] ?? 0
    const to = lut.values[(lower + 1) * 3 + channel] ?? 0
    out[channel] = from + (to - from) * share
  }
}

/**
 * A 3D LUT by tetrahedral interpolation: the cell around the colour is cut
 * into six tetrahedra, and the colour is a mix of the four corners of the one
 * it lies in, walked from the cell's low corner along the axes in order of
 * their fractions, largest first. Both browser engines' shaders do the same.
 */
function tetrahedral(
  lut: Lut,
  at: readonly number[],
  out: [number, number, number],
): void {
  const { size, values } = lut
  const [x = 0, y = 0, z = 0] = at
  const red = Math.min(Math.floor(x), size - 2)
  const green = Math.min(Math.floor(y), size - 2)
  const blue = Math.min(Math.floor(z), size - 2)
  const fr = x - red
  const fg = y - green
  const fb = z - blue
  const dr = 3
  const dg = 3 * size
  const db = 3 * size * size
  let first: number
  let second: number
  let most: number
  let middle: number
  let least: number
  if (fr > fg) {
    if (fg > fb) [first, second, most, middle, least] = [dr, dg, fr, fg, fb]
    else if (fr > fb)
      [first, second, most, middle, least] = [dr, db, fr, fb, fg]
    else [first, second, most, middle, least] = [db, dr, fb, fr, fg]
  } else if (fb > fg) {
    ;[first, second, most, middle, least] = [db, dg, fb, fg, fr]
  } else if (fb > fr) {
    ;[first, second, most, middle, least] = [dg, db, fg, fb, fr]
  } else {
    ;[first, second, most, middle, least] = [dg, dr, fg, fr, fb]
  }
  const low = red * dr + green * dg + blue * db
  for (const channel of CHANNELS) {
    const c0 = values[low + channel] ?? 0
    const c1 = values[low + first + channel] ?? 0
    const c2 = values[low + first + second + channel] ?? 0
    const c3 = values[low + dr + dg + db + channel] ?? 0
    out[channel] =
      c0 + (c1 - c0) * most + (c2 - c1) * middle + (c3 - c2) * least
  }
}

/** The LUT's colour for an input colour in the space the LUT expects. */
export function sampleLut(
  lut: Lut,
  red: number,
  green: number,
  blue: number,
): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0]
  const at = [
    gridPosition(lut, 0, red),
    gridPosition(lut, 1, green),
    gridPosition(lut, 2, blue),
  ]
  if (lut.dimension === 1) curve(lut, at, out)
  else tetrahedral(lut, at, out)
  return out
}

/** Looks a colour of sRGB values up in the LUT in place, without rounding or holding what the LUT gives. */
export function lookUpColour(
  lut: Lut,
  input: LutInput,
  colour: [number, number, number],
): void {
  if (input === LutInput.Srgb) {
    const [red, green, blue] = sampleLut(lut, ...colour)
    colour[0] = red
    colour[1] = green
    colour[2] = blue
    return
  }
  const [red, green, blue] = sampleLut(
    lut,
    srgbToLinear(colour[0]),
    srgbToLinear(colour[1]),
    srgbToLinear(colour[2]),
  )
  colour[0] = linearToSrgb(red)
  colour[1] = linearToSrgb(green)
  colour[2] = linearToSrgb(blue)
}

/** For each of the 256 levels of a channel, where it falls on the LUT's grid. */
function positionsOf(lut: Lut, input: LutInput): Float64Array[] {
  return CHANNELS.map((channel) => {
    const positions = new Float64Array(256)
    for (let level = 0; level < 256; level += 1) {
      const value = level / 255
      positions[level] = gridPosition(
        lut,
        channel,
        input === LutInput.Linear ? srgbToLinear(value) : value,
      )
    }
    return positions
  })
}

function encoded(value: number, input: LutInput): number {
  const held = Math.min(1, Math.max(0, value))
  return Math.round(
    (input === LutInput.Linear ? linearToSrgb(held) : held) * 255,
  )
}

/** A copy of 8-bit sRGB RGBA pixels with each colour looked up in the LUT; alpha is kept. */
export function applyLut(
  pixels: Uint8Array,
  lut: Lut,
  input: LutInput,
): Uint8Array {
  const [reds, greens, blues] = positionsOf(lut, input)
  const read = lut.dimension === 1 ? curve : tetrahedral
  const result = new Uint8Array(pixels)
  const at = [0, 0, 0]
  const out: [number, number, number] = [0, 0, 0]
  for (let pixel = 0; pixel < pixels.length; pixel += RGBA) {
    at[0] = reds?.[pixels[pixel] ?? 0] ?? 0
    at[1] = greens?.[pixels[pixel + 1] ?? 0] ?? 0
    at[2] = blues?.[pixels[pixel + 2] ?? 0] ?? 0
    read(lut, at, out)
    result[pixel] = encoded(out[0], input)
    result[pixel + 1] = encoded(out[1], input)
    result[pixel + 2] = encoded(out[2], input)
  }
  return result
}
