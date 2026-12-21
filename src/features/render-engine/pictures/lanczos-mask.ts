import type { Pixels } from '@/features/render-engine/renderer'

/** How far lanczos3 reaches each side, in input pixels at a factor of one. */
export const LANCZOS_REACH = 3
/** libvips quantises where it samples to 1/128 of a pixel, cut toward zero, then rounds that to the 1/64 above the pixel it lies in. */
const FINE_STEPS = 128
const SUBPIXELS = 64
/** The whole number libvips scales its weights to for 8-bit pictures, cutting off what is left over. */
const WEIGHT_SCALE = 4096
/** What a mask adds to each number it keeps in two bytes, so a negative one is kept too. */
export const LANCZOS_MASK_ZERO = 32768
const BYTE = 256
const BYTES_PER_PIXEL = 4
/** A mask pixel keeps two numbers, two bytes each. */
const NUMBERS_PER_PIXEL = 2

/** lanczos3 as libvips works it out, in doubles. */
function lanczos3(x: number): number {
  if (x === 0) return 1
  if (x < -LANCZOS_REACH || x >= LANCZOS_REACH) return 0
  const turn = Math.PI * x
  return (
    (LANCZOS_REACH * Math.sin(turn) * Math.sin(turn / LANCZOS_REACH)) /
    (turn * turn)
  )
}

/** Where libvips samples for output pixel `place`, to the 1/64 of a pixel it takes it to. */
function samplePoint(factor: number, offset: number, place: number): number {
  const exact = (place + 0.5) * factor - 0.5 + offset
  const corner = Math.floor(exact)
  const fine = Math.trunc(exact * FINE_STEPS) - corner * FINE_STEPS
  return corner + ((fine + 1) >> 1) / SUBPIXELS
}

/** The taps of one output pixel: the first input pixel it reads and its weight for each pixel from there on. */
export interface LanczosTaps {
  first: number
  weights: ReadonlyArray<number>
}

/**
 * The weights libvips' reduce gives output pixel `place` of a lanczos3
 * shrink by `factor` of an 8-bit picture, moved by its centring `offset`:
 * lanczos3 about the sample point for every input pixel within its reach,
 * normalised and cut down to whole numbers out of 4096. Worked out in
 * doubles, as libvips does, since a GPU's 32-bit floats cut some of them to
 * the whole number below.
 */
export function lanczosWeights(
  factor: number,
  offset: number,
  place: number,
): LanczosTaps {
  const centre = samplePoint(factor, offset, place)
  const reach = LANCZOS_REACH * factor
  const first = Math.ceil(centre - reach)
  const last = Math.floor(centre + reach)
  const exact: number[] = []
  let total = 0
  for (let index = first; index <= last; index++) {
    const weight = lanczos3((index - centre) / factor)
    exact.push(weight)
    total += weight
  }
  const weights: number[] = []
  for (const weight of exact) {
    const whole = Math.trunc((weight / total) * WEIGHT_SCALE)
    weights.push(whole === 0 ? 0 : whole)
  }
  return { first, weights }
}

function putTwoBytes(data: Uint8Array, index: number, value: number): void {
  const kept = value + LANCZOS_MASK_ZERO
  data[index] = Math.floor(kept / BYTE)
  data[index + 1] = kept % BYTE
}

/**
 * The weights of output pixels `output.start` to `output.end` as a
 * picture the Resample shader reads: a column per output pixel, its first
 * pixel holding where its taps start, counted from `readsStart`, and how
 * many there are, and the pixels below it its weights, two to a pixel. Each
 * number is kept in two bytes, high then low, offset by
 * `LANCZOS_MASK_ZERO`.
 */
export function lanczosMask(
  factor: number,
  offset: number,
  output: { start: number; end: number },
  readsStart: number,
): Pixels {
  const columns: LanczosTaps[] = []
  let most = 0
  for (let place = output.start; place < output.end; place++) {
    const taps = lanczosWeights(factor, offset, place)
    columns.push(taps)
    most = Math.max(most, taps.weights.length)
  }
  const width = columns.length
  const height = 1 + Math.ceil(most / NUMBERS_PER_PIXEL)
  const data = new Uint8Array(width * height * BYTES_PER_PIXEL)
  const at = (column: number, row: number, number: number): number =>
    (row * width + column) * BYTES_PER_PIXEL + number * 2
  for (const [column, taps] of columns.entries()) {
    putTwoBytes(data, at(column, 0, 0), taps.first - readsStart)
    putTwoBytes(data, at(column, 0, 1), taps.weights.length)
    for (const [tap, weight] of taps.weights.entries()) {
      const row = 1 + Math.floor(tap / NUMBERS_PER_PIXEL)
      putTwoBytes(data, at(column, row, tap % NUMBERS_PER_PIXEL), weight)
    }
  }
  return { width, height, data }
}
