import type { Pixels } from '@/features/render-engine/renderer'

/** A convolution kernel as libvips takes one: its weights row by row, each sum divided by `scale`, then `offset` added. */
export interface Kernel {
  width: number
  height: number
  weights: ReadonlyArray<number>
  scale: number
  offset: number
}

/** A one-dimensional mask, run across and then down. */
export interface SeparableMask {
  weights: ReadonlyArray<number>
  scale: number
}

/** A mask in fixed point: each weight a whole number out of 2 to the `shift`. */
export interface FixedPointMask {
  weights: ReadonlyArray<number>
  shift: number
}

const OPAQUE = 255
/** gaussmat's integer weights are its heights times this, rounded. */
const GAUSSIAN_INTEGER_HEIGHT = 20
/** gaussmat looks no further out than this many sigmas. */
const GAUSSIAN_SIGMAS = 8
/** libvips' vector path keeps the largest weight in fixed point under 2 to this. */
const FIXED_POINT_BITS = 6
const BYTES_PER_PIXEL = 4

/** libvips' VIPS_RINT: to the nearest whole number, halves away from zero. */
function roundAway(value: number): number {
  return value < 0 ? -Math.floor(-value + 0.5) : Math.floor(value + 0.5)
}

/**
 * The one-dimensional Gaussian mask libvips' gaussmat makes for `sigma`:
 * as wide as the heights stay at or above `minAmplitude`, each height
 * rounded from twenty times itself unless `integer` is false, scaled by
 * their sum.
 */
export function gaussianMask(
  sigma: number,
  minAmplitude: number,
  integer: boolean,
): SeparableMask {
  const twiceVariance = 2 * sigma * sigma
  const furthest = Math.max(0, Math.trunc(GAUSSIAN_SIGMAS * sigma))
  let reach = 0
  while (
    reach < furthest &&
    Math.exp(-(reach * reach) / twiceVariance) >= minAmplitude
  )
    reach += 1
  const width = 2 * Math.max(reach - 1, 0) + 1
  const centre = Math.floor(width / 2)
  const weights: number[] = []
  let sum = 0
  for (let index = 0; index < width; index++) {
    const distance = index - centre
    const height = Math.exp(-(distance * distance) / twiceVariance)
    const weight = integer
      ? roundAway(GAUSSIAN_INTEGER_HEIGHT * height)
      : height
    weights.push(weight)
    sum += weight
  }
  return { weights, scale: sum === 0 ? 1 : sum }
}

/**
 * A mask in the fixed point libvips' vector path runs 8-bit pictures
 * through: the weights over the scale, times the largest power of two that
 * keeps the largest of them under 64, rounded.
 */
export function fixedPointMask(mask: SeparableMask): FixedPointMask {
  let largest = 0
  for (const weight of mask.weights)
    largest = Math.max(largest, weight / mask.scale)
  const shift = FIXED_POINT_BITS - Math.ceil(Math.log2(largest))
  const weights: number[] = []
  for (const weight of mask.weights)
    weights.push(roundAway((weight / mask.scale) * 2 ** shift))
  return { weights, shift }
}

/**
 * A sum of weights times one value in 32-bit floats, as libvips' float
 * convolution adds them up, with and without a fused multiply-add, since
 * a GPU may use either.
 */
function floatSums(
  weights: ReadonlyArray<number>,
  value: number,
): [number, number] {
  let separate = 0
  let fused = 0
  for (const weight of weights) {
    const single = Math.fround(weight)
    separate = Math.fround(separate + Math.fround(single * value))
    fused = Math.fround(fused + single * value)
  }
  return [separate, fused]
}

/** What libvips' float convolution makes of a picture that is `value` everywhere, both ways it may add up. */
function floatConvolved(
  weights: ReadonlyArray<number>,
  scale: number,
  offset: number,
  value: number,
): [number, number] {
  const [separate, fused] = floatSums(weights, value)
  return [
    Math.fround(Math.fround(separate / scale) + offset),
    Math.fround(Math.fround(fused / scale) + offset),
  ]
}

/**
 * Whether a kernel leaves an opaque alpha exactly opaque, as libvips works
 * it out in 32-bit floats. Sharp convolves an opaque picture without its
 * alpha and a see-through one with it, so only then do the two agree on
 * the opaque pixels the browser cannot tell apart.
 */
export function kernelKeepsOpaque(kernel: Kernel): boolean {
  return floatConvolved(
    kernel.weights,
    kernel.scale,
    kernel.offset,
    OPAQUE,
  ).every((value) => value === OPAQUE)
}

/** As `kernelKeepsOpaque`, for a float mask run across and then down. */
export function separableKeepsOpaque(mask: SeparableMask): boolean {
  for (const across of floatConvolved(mask.weights, mask.scale, 0, OPAQUE)) {
    for (const down of floatConvolved(mask.weights, mask.scale, 0, across)) {
      if (down !== OPAQUE) return false
    }
  }
  return true
}

/** One fixed-point pass over a picture that is `value` everywhere: its sum rounded at the shift, held to 8 bits. */
function fixedPass(mask: FixedPointMask, value: number): number {
  let sum = 0
  for (const weight of mask.weights) sum += weight * value
  const rounded = Math.floor((sum + 2 ** (mask.shift - 1)) / 2 ** mask.shift)
  return Math.min(OPAQUE, Math.max(0, rounded))
}

/** As `kernelKeepsOpaque`, for a fixed-point mask run across and then down. */
export function fixedKeepsOpaque(mask: FixedPointMask): boolean {
  return fixedPass(mask, fixedPass(mask, OPAQUE)) === OPAQUE
}

/** Weights as a picture a shader reads: one a pixel, row by row, each the bytes of its 32-bit float, lowest first. */
export function kernelPixels(
  weights: ReadonlyArray<number> | Float32Array,
  width: number,
  height: number,
): Pixels {
  const data = new Uint8Array(width * height * BYTES_PER_PIXEL)
  const view = new DataView(data.buffer)
  for (const [index, weight] of weights.entries())
    view.setFloat32(index * BYTES_PER_PIXEL, weight, true)
  return { width, height, data }
}
