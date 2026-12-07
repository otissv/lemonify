import { gaussianBlur } from '@/features/painting/coverage-grid'
import type { Grid } from '@/features/painting/coverage-grid'
import { PERCENT } from '@/lib/numbers'

/** The middle grey, about which contrast sharpens and smoothing decides what is kept. */
const MIDDLE = 0.5
/** How much a shift edge of 25% bends the greys: each 25% halves or doubles the power the greys are raised to. */
const SHIFT_PER_DOUBLING = 25

function clampShare(value: number): number {
  return Math.min(1, Math.max(0, value))
}

/**
 * Sharpens a soft edge about the middle grey (Select and Mask's Contrast):
 * at `amount` percent the greys spread out from the middle grey
 * 1 / (1 - amount) times as fast, so 100% leaves a hard edge where the
 * middle grey was. Black and white stay as they are.
 */
export function contrasted(grid: Grid, amount: number): void {
  const { values } = grid
  const share = amount / PERCENT
  if (share >= 1) {
    for (let index = 0; index < values.length; index += 1)
      values[index] = (values[index] ?? 0) >= MIDDLE ? 1 : 0
    return
  }
  const slope = 1 / (1 - share)
  for (let index = 0; index < values.length; index += 1)
    values[index] = clampShare(((values[index] ?? 0) - MIDDLE) * slope + MIDDLE)
}

/**
 * Moves a soft edge out (`by` above 0) or in (below 0) by `by` percent
 * (Select and Mask's Shift Edge): each grey is raised to the power
 * 2^(-by / 25), which lifts the greys toward white to move the edge out and
 * lowers them toward black to move it in. Black and white stay as they are,
 * so a hard edge stays where it is; feather or smooth first to move it.
 */
export function shiftedEdge(grid: Grid, by: number): void {
  const { values } = grid
  const power = 2 ** (-by / SHIFT_PER_DOUBLING)
  for (let index = 0; index < values.length; index += 1)
    values[index] = clampShare(values[index] ?? 0) ** power
}

/**
 * Rounds off a jagged edge (Select and Mask's Smooth): blurred by a Gaussian
 * of `sigmaX` and `sigmaY` drawn pixels, then kept where at least half is
 * covered, so notches and spurs narrower than the blur go and the edge is
 * hard again. Feather after it to soften the edge.
 */
export function smoothed(grid: Grid, sigmaX: number, sigmaY: number): void {
  gaussianBlur(grid, sigmaX, sigmaY)
  const { values } = grid
  for (let index = 0; index < values.length; index += 1)
    values[index] = (values[index] ?? 0) >= MIDDLE ? 1 : 0
}
