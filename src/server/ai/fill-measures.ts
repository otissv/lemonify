/**
 * Measures that tell a working generative fill from a broken one. A device that
 * computes a graph wrongly gives noise, which still differs from what it
 * replaced, but also spoils the picture around the area, which a working fill
 * gives back nearly as it was.
 */

const RGB = 3
const RGBA = 4

export interface TensorDifference {
  /** The root mean square of the difference, against the reference's. */
  relative: number
  /** How many numbers are NaN or infinite. */
  nonFinite: number
}

/** How far `found` is from `reference`, the same graph's output for the same input. */
export function tensorDifference(
  reference: Float32Array,
  found: Float32Array,
): TensorDifference {
  if (reference.length !== found.length)
    throw new RangeError('The two tensors are not the same size.')
  let difference = 0
  let size = 0
  let nonFinite = 0
  for (const [index, value] of found.entries()) {
    const expected = reference[index] ?? 0
    if (!Number.isFinite(value)) nonFinite += 1
    difference += (value - expected) ** 2
    size += expected ** 2
  }
  const relative =
    nonFinite > 0 ? Number.POSITIVE_INFINITY : Math.sqrt(difference / size)
  return { relative, nonFinite }
}

/**
 * The mean difference, in levels of 0 to 255, between the picture and a fill's
 * colours where the fill is clear: the part of the crop the model was to keep.
 * Both are RGBA of the same size. Pixels outside the crop are all zero.
 */
export function keptDifference(picture: Uint8Array, fill: Uint8Array): number {
  let total = 0
  let count = 0
  for (let at = 0; at < fill.length; at += RGBA) {
    const [r, g, b, alpha] = fill.subarray(at, at + RGBA)
    if (alpha !== 0 || (r === 0 && g === 0 && b === 0)) continue
    for (let channel = 0; channel < RGB; channel += 1) {
      total += Math.abs(
        (fill[at + channel] ?? 0) - (picture[at + channel] ?? 0),
      )
      count += 1
    }
  }
  if (count === 0) throw new RangeError('The fill keeps none of the picture.')
  return total / count
}
