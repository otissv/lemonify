import { BYTES_PER_PIXEL } from '@/features/render-engine/render-engine-limits'
import type { Pixels } from '@/features/render-engine/renderer'
import { checkPixels } from '@/features/render-engine/texture-size'

/** How far a channel may be from Sharp's and still count as the same (decision 16). */
export const PARITY_CHANNEL_TOLERANCE = 3
/** The share of pixels that must be within the tolerance on every channel (decision 16). */
export const PARITY_WITHIN_SHARE = 0.995
/** No channel of any pixel may be further than this from Sharp's (decision 16). */
export const PARITY_WORST_DIFFERENCE = 32

const MAX_DIFFERENCE = 255

export interface ParityResult {
  sameSize: boolean
  /** The share of pixels within the tolerance on every channel. */
  withinShare: number
  /** The largest difference of any channel of any pixel. */
  worstDifference: number
  passes: boolean
}

function pixelDifference(
  actual: Uint8Array,
  expected: Uint8Array,
  at: number,
): number {
  let worst = 0
  for (let channel = 0; channel < BYTES_PER_PIXEL; channel += 1) {
    const actualValue = actual[at + channel] ?? 0
    const expectedValue = expected[at + channel] ?? 0
    worst = Math.max(worst, Math.abs(actualValue - expectedValue))
  }
  return worst
}

/**
 * Compares a browser engine's picture at full size with Sharp's (decision 26)
 * by the one rule for every step of decision 16: at least 99.5% of pixels
 * within 3/255 on every channel, and no pixel more than 32/255 off. Pictures
 * of different sizes never pass.
 */
export function compareWithSharp(
  actual: Pixels,
  expected: Pixels,
): ParityResult {
  checkPixels(actual)
  checkPixels(expected)
  if (actual.width !== expected.width || actual.height !== expected.height) {
    return {
      sameSize: false,
      withinShare: 0,
      worstDifference: MAX_DIFFERENCE,
      passes: false,
    }
  }
  const pixelCount = actual.width * actual.height
  let within = 0
  let worstDifference = 0
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const difference = pixelDifference(
      actual.data,
      expected.data,
      pixel * BYTES_PER_PIXEL,
    )
    if (difference <= PARITY_CHANNEL_TOLERANCE) within += 1
    worstDifference = Math.max(worstDifference, difference)
  }
  const withinShare = within / pixelCount
  return {
    sameSize: true,
    withinShare,
    worstDifference,
    passes:
      withinShare >= PARITY_WITHIN_SHARE &&
      worstDifference <= PARITY_WORST_DIFFERENCE,
  }
}
/** How far on average, over every channel of every pixel, a smaller view may be from Sharp's full-size picture shrunk to it (decision 26). */
export const ZOOMED_OUT_AVERAGE_DIFFERENCE = 3

export interface ZoomedOutResult {
  sameSize: boolean
  /** The average difference of every channel of every pixel. */
  averageDifference: number
  passes: boolean
}

/**
 * Compares a browser engine's picture drawn smaller than full size with
 * Sharp's full-size picture shrunk to the same size (decision 26): the
 * engine draws a smaller view from smaller pictures, so single pixels may
 * differ, but on average it must be within 3/255. Pictures of different
 * sizes never pass.
 */
export function compareZoomedOut(
  actual: Pixels,
  expected: Pixels,
): ZoomedOutResult {
  checkPixels(actual)
  checkPixels(expected)
  if (actual.width !== expected.width || actual.height !== expected.height) {
    return { sameSize: false, averageDifference: MAX_DIFFERENCE, passes: false }
  }
  let total = 0
  for (let at = 0; at < actual.data.length; at += 1) {
    total += Math.abs((actual.data[at] ?? 0) - (expected.data[at] ?? 0))
  }
  const averageDifference = total / actual.data.length
  return {
    sameSize: true,
    averageDifference,
    passes: averageDifference <= ZOOMED_OUT_AVERAGE_DIFFERENCE,
  }
}
