/** The most grid points along one axis of a 3D LUT: 129 cubed is 25 MB stored. */
export const MAX_3D_LUT_SIZE = 129
/** The most entries of a 1D LUT, as the cube format allows. */
export const MAX_1D_LUT_SIZE = 65536
export const MIN_LUT_SIZE = 2

export type Triple = readonly [number, number, number]

export type LutDimension = 1 | 3

/**
 * A lookup table. A 3D LUT holds size cubed output colours, red changing
 * fastest; a 1D LUT holds size entries, a curve for each channel. The domain
 * is the input range the grid spans.
 */
export interface Lut {
  dimension: LutDimension
  size: number
  domainMin: Triple
  domainMax: Triple
  /** Red, green and blue of every entry. */
  values: Float32Array
}

/** A LUT file or its contents cannot be used; the message is shown to the person. */
export class LutFileError extends Error {
  override name = 'LutFileError'
}

export function entryCount(dimension: LutDimension, size: number): number {
  return dimension === 3 ? size ** 3 : size
}

/** Refuses a size its dimension does not allow, before anything is read or made for it. */
export function checkLutSize(dimension: LutDimension, size: number): void {
  const most = dimension === 3 ? MAX_3D_LUT_SIZE : MAX_1D_LUT_SIZE
  if (Number.isInteger(size) && size >= MIN_LUT_SIZE && size <= most) return
  throw new LutFileError(
    `A ${dimension}D LUT has a size between ${MIN_LUT_SIZE} and ${most}, not ${size}.`,
  )
}

function checkDomain(min: Triple, max: Triple): void {
  for (const channel of [0, 1, 2] as const) {
    const low = min[channel]
    const high = max[channel]
    if (Number.isFinite(low) && Number.isFinite(high) && low < high) continue
    throw new LutFileError(
      "The LUT's domain minimum must be below its maximum in every channel.",
    )
  }
}

/** The LUT, once its size, domain and values are known to fit each other. */
export function checkedLut(lut: Lut): Lut {
  checkLutSize(lut.dimension, lut.size)
  checkDomain(lut.domainMin, lut.domainMax)
  const expected = entryCount(lut.dimension, lut.size)
  if (lut.values.length !== expected * 3) {
    throw new LutFileError(
      `The LUT should have ${expected} colours, but has ${lut.values.length / 3}.`,
    )
  }
  for (const value of lut.values) {
    if (!Number.isFinite(value)) {
      throw new LutFileError('Every value of a LUT must be a finite number.')
    }
  }
  return lut
}

/** The LUT that changes nothing, on a 3D grid of this size. */
export function identityLut(size: number): Lut {
  checkLutSize(3, size)
  const values = new Float32Array(size ** 3 * 3)
  const step = 1 / (size - 1)
  let at = 0
  for (let blue = 0; blue < size; blue += 1) {
    for (let green = 0; green < size; green += 1) {
      for (let red = 0; red < size; red += 1) {
        values[at] = red * step
        values[at + 1] = green * step
        values[at + 2] = blue * step
        at += 3
      }
    }
  }
  return {
    dimension: 3,
    size,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    values,
  }
}

/** "LUT1" read as a little-endian word. */
const MAGIC = 0x3154554c
/** Magic, dimension, size, then three domain minimums and three maximums. */
const HEADER_WORDS = 9
const WORD_BYTES = 4
const NOT_STORED_LUT = 'This is not a stored LUT.'

/** The LUT as it is stored and sent to the browser: a header and the values, all little-endian 32-bit. */
export function encodeLut(lut: Lut): Uint8Array {
  const bytes = new Uint8Array((HEADER_WORDS + lut.values.length) * WORD_BYTES)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, MAGIC, true)
  view.setUint32(4, lut.dimension, true)
  view.setUint32(8, lut.size, true)
  const domain = [...lut.domainMin, ...lut.domainMax]
  for (const [index, value] of domain.entries()) {
    view.setFloat32((3 + index) * WORD_BYTES, value, true)
  }
  for (let index = 0; index < lut.values.length; index += 1) {
    const offset = (HEADER_WORDS + index) * WORD_BYTES
    view.setFloat32(offset, lut.values[index] ?? 0, true)
  }
  return bytes
}

export function decodeLut(bytes: Uint8Array): Lut {
  if (bytes.byteLength < HEADER_WORDS * WORD_BYTES) {
    throw new LutFileError(NOT_STORED_LUT)
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const float = (index: number): number =>
    view.getFloat32(index * WORD_BYTES, true)
  const dimension = view.getUint32(4, true)
  if (
    view.getUint32(0, true) !== MAGIC ||
    (dimension !== 1 && dimension !== 3)
  ) {
    throw new LutFileError(NOT_STORED_LUT)
  }
  const size = view.getUint32(8, true)
  checkLutSize(dimension, size)
  const length = entryCount(dimension, size) * 3
  if (bytes.byteLength !== (HEADER_WORDS + length) * WORD_BYTES) {
    throw new LutFileError(NOT_STORED_LUT)
  }
  const values = new Float32Array(length)
  for (let index = 0; index < length; index += 1) {
    values[index] = float(HEADER_WORDS + index)
  }
  return checkedLut({
    dimension,
    size,
    domainMin: [float(3), float(4), float(5)],
    domainMax: [float(6), float(7), float(8)],
    values,
  })
}
