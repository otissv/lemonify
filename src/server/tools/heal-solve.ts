import { HEAL_RELAX_PASSES } from '@/features/painting/sampled-strokes'

import { CHANNELS } from './raw-pixels.ts'

/** One level of the solve: a value for each pixel, premultiplied colour, and how much of it is known, from 0 to 1. */
interface Level {
  width: number
  height: number
  values: Float32Array
  known: Float32Array
}

/** The next coarser level: each pixel the average of the known parts of the 2 by 2 block under it, known by the average share of that block that is known. */
function pulled(fine: Level): Level {
  const width = Math.ceil(fine.width / 2)
  const height = Math.ceil(fine.height / 2)
  const values = new Float32Array(width * height * CHANNELS)
  const known = new Float32Array(width * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let weight = 0
      const sum = [0, 0, 0, 0]
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ] as const) {
        const fx = 2 * x + dx
        const fy = 2 * y + dy
        if (fx >= fine.width || fy >= fine.height) continue
        const index = fy * fine.width + fx
        const share = fine.known[index] ?? 0
        weight += share
        for (let channel = 0; channel < CHANNELS; channel += 1) {
          sum[channel] =
            (sum[channel] ?? 0) +
            (fine.values[index * CHANNELS + channel] ?? 0) * share
        }
      }
      const index = y * width + x
      known[index] = weight / 4
      if (weight <= 0) continue
      for (let channel = 0; channel < CHANNELS; channel += 1) {
        values[index * CHANNELS + channel] = (sum[channel] ?? 0) / weight
      }
    }
  }
  return { width, height, values, known }
}

/** The level's known values, its unknown parts taken from the coarser level's answer at the pixel above. */
function pushed(
  level: Level,
  coarse: Float32Array,
  coarseWidth: number,
): Float32Array {
  const answer = new Float32Array(level.values.length)
  for (let y = 0; y < level.height; y += 1) {
    for (let x = 0; x < level.width; x += 1) {
      const index = y * level.width + x
      const share = level.known[index] ?? 0
      const above = ((y >> 1) * coarseWidth + (x >> 1)) * CHANNELS
      for (let channel = 0; channel < CHANNELS; channel += 1) {
        const at = index * CHANNELS + channel
        answer[at] =
          (level.values[at] ?? 0) * share +
          (coarse[above + channel] ?? 0) * (1 - share)
      }
    }
  }
  return answer
}

/** One pass of averaging: each pixel's unknown part becomes the mean of its four neighbours, a pixel past the edge counting as the pixel itself. */
function relaxed(level: Level, answer: Float32Array): Float32Array {
  const next = new Float32Array(answer.length)
  const { width, height } = level
  for (let y = 0; y < height; y += 1) {
    const up = Math.max(0, y - 1)
    const down = Math.min(height - 1, y + 1)
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x
      const share = level.known[index] ?? 0
      const left = y * width + Math.max(0, x - 1)
      const right = y * width + Math.min(width - 1, x + 1)
      const above = up * width + x
      const below = down * width + x
      for (let channel = 0; channel < CHANNELS; channel += 1) {
        const mean =
          ((answer[left * CHANNELS + channel] ?? 0) +
            (answer[right * CHANNELS + channel] ?? 0) +
            (answer[above * CHANNELS + channel] ?? 0) +
            (answer[below * CHANNELS + channel] ?? 0)) /
          4
        const at = index * CHANNELS + channel
        next[at] = (level.values[at] ?? 0) * share + mean * (1 - share)
      }
    }
  }
  return next
}

/**
 * Fills the unknown pixels of an area smoothly from the known ones around
 * them (decision 32): a membrane solve of Laplace's equation by pull-push
 * multigrid. The known values are averaged down to a single pixel, then each
 * finer level starts from the coarser answer and averages its unknown pixels
 * with their neighbours `HEAL_RELAX_PASSES` times. The number of passes is
 * fixed, so the engines take exactly these steps and find the same answer.
 * `values` is premultiplied colour, four channels a pixel, and `known` is 1
 * where a pixel is known and 0 where it is to be filled.
 */
export function solveMembrane(
  values: Float32Array,
  known: Float32Array,
  width: number,
  height: number,
): Float32Array {
  const levels: Level[] = [{ width, height, values, known }]
  for (
    let level = levels[0];
    level !== undefined && (level.width > 1 || level.height > 1);
  ) {
    level = pulled(level)
    levels.push(level)
  }
  const coarsest = levels.at(-1)
  if (coarsest === undefined) return new Float32Array(values.length)
  let answer = coarsest.values
  let answerWidth = coarsest.width
  for (let index = levels.length - 2; index >= 0; index -= 1) {
    const level = levels[index]
    if (level === undefined) continue
    answer = pushed(level, answer, answerWidth)
    for (let pass = 0; pass < HEAL_RELAX_PASSES; pass += 1) {
      answer = relaxed(level, answer)
    }
    answerWidth = level.width
  }
  return answer
}
