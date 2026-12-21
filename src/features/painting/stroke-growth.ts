import type { Stroke } from '@/features/painting/stroke'

/**
 * How a stroke being drawn grew from the pen's last move. Every change of
 * the stroke is a stroke of its own, since a stroke never changes; this ties
 * them together, so what was worked out for the points that stay is kept
 * and only the points after them are worked on at each move (decision 43 of
 * the browser preview to-do).
 */
export interface StrokeGrowth {
  /** The same for every change of one stroke being drawn, and for no other stroke. Every change on a line has the same brush. */
  line: object
  /** How many of the stroke's leading points every later change on the line has too, the very same points. It never falls from one change to the next. */
  settled: number
}

const GROWTHS = new WeakMap<Stroke, StrokeGrowth>()

/** Says how a stroke being drawn grew. A stroke nothing is said of is worked out from all its points. */
export function markGrowth(stroke: Stroke, growth: StrokeGrowth): void {
  GROWTHS.set(stroke, growth)
}

export function growthOf(stroke: Stroke): StrokeGrowth | undefined {
  return GROWTHS.get(stroke)
}
