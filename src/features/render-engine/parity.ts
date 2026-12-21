import { BYTES_PER_PIXEL } from '@/features/render-engine/render-engine-limits'
import type { Pixels } from '@/features/render-engine/renderer'
import { checkPixels } from '@/features/render-engine/texture-size'

/** How far a channel may be from Sharp's and still count as the same (decision 16). */
export const PARITY_CHANNEL_TOLERANCE = 3
/** The share of pixels that must be within the tolerance on every channel (decision 16). */
export const PARITY_WITHIN_SHARE = 0.995
/** No channel of any pixel may be further than this from Sharp's, colour counted multiplied by alpha (decisions 16 and 35). */
export const PARITY_WORST_DIFFERENCE = 32

const MAX_DIFFERENCE = 255
const ALPHA = 3

export interface ParityResult {
  sameSize: boolean
  /** The share of pixels within the tolerance on every channel. */
  withinShare: number
  /** The largest difference of any channel of any pixel, colour multiplied by alpha, as the screen shows it, and alpha as it is (decision 35). */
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

/** A channel as the screen shows it: colour multiplied by its pixel's alpha, and alpha as it is. */
function shownChannel(data: Uint8Array, at: number, channel: number): number {
  const value = data[at + channel] ?? 0
  if (channel === ALPHA) return value
  return (value * (data[at + ALPHA] ?? 0)) / MAX_DIFFERENCE
}

/** The largest difference of any channel of a pixel as the screen shows it. */
function shownWorst(
  actual: Uint8Array,
  expected: Uint8Array,
  at: number,
): number {
  let worst = 0
  for (let channel = 0; channel < BYTES_PER_PIXEL; channel += 1) {
    const difference = Math.abs(
      shownChannel(actual, at, channel) - shownChannel(expected, at, channel),
    )
    worst = Math.max(worst, difference)
  }
  return worst
}

/**
 * Compares a browser engine's picture at full size with Sharp's (decision 26)
 * by the one rule for every step of decision 16: at least 99.5% of pixels
 * within 3/255 on every channel, and no pixel more than 32/255 off. The
 * worst pixel counts colour multiplied by alpha, as the screen shows it, so
 * a level of rounding in a nearly see-through pixel, which grows when its
 * colour is made straight, does not fail a step (decision 35). Pictures of
 * different sizes never pass.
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
    const at = pixel * BYTES_PER_PIXEL
    if (
      pixelDifference(actual.data, expected.data, at) <=
      PARITY_CHANNEL_TOLERANCE
    )
      within += 1
    worstDifference = Math.max(
      worstDifference,
      shownWorst(actual.data, expected.data, at),
    )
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

/** How far apart two pixels look in all: each channel as the screen shows it. */
function shownDifference(
  actual: Uint8Array,
  expected: Uint8Array,
  at: number,
): number {
  let total = 0
  for (let channel = 0; channel < BYTES_PER_PIXEL; channel += 1) {
    total += Math.abs(
      shownChannel(actual, at, channel) - shownChannel(expected, at, channel),
    )
  }
  return total
}

/**
 * Compares a browser engine's picture drawn smaller than full size with
 * Sharp's full-size picture shrunk to the same size (decision 26): the
 * engine draws a smaller view from smaller pictures, so single pixels may
 * differ, but on average it must be within 3/255. Colour counts multiplied
 * by alpha, as the screen shows it, so the colour of a pixel no one can see
 * does not count (decision 32): shrinking leaves such a pixel black, while a
 * step drawn on the smaller picture may colour it. Pictures of different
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
  for (let at = 0; at < actual.data.length; at += BYTES_PER_PIXEL) {
    total += shownDifference(actual.data, expected.data, at)
  }
  const averageDifference = total / actual.data.length
  return {
    sameSize: true,
    averageDifference,
    passes: averageDifference <= ZOOMED_OUT_AVERAGE_DIFFERENCE,
  }
}
