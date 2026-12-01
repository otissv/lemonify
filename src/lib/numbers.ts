/** A share written out of a hundred. */
export const PERCENT = 100

/** The largest value of an 8-bit channel. */
export const BYTE_MAX = 255

/** `value`, kept between `min` and `max`. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}
