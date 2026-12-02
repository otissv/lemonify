import type { StrokePoint } from '@/features/painting/stroke'
import { PERCENT } from '@/lib/numbers'

/** The most dabs one stroke is drawn with; a longer stroke spaces them further apart, so a stroke cannot make the server draw without end. */
export const MAX_DABS_PER_STROKE = 20_000
/** The narrowest the brush gets at the lightest pressure, as a share of its size. */
const MIN_PRESSURE = 0.05
/** The smallest gap between dabs, in layer pixels. */
const MIN_SPACING = 0.25

/** One dab of the brush: x and y in the layer's coordinates, and its radius there. */
export type Dab = [x: number, y: number, radius: number]

interface DabShape {
  /** The brush's diameter at full pressure, in layer pixels. */
  size: number
  /** The gap between dabs, as a percentage of the size. */
  spacing: number
}

function pathLength(points: ReadonlyArray<StrokePoint>): number {
  let length = 0
  for (let index = 1; index < points.length; index += 1) {
    const [ax, ay] = points[index - 1] ?? [0, 0]
    const [bx, by] = points[index] ?? [0, 0]
    length += Math.hypot(bx - ax, by - ay)
  }
  return length
}

function dab(point: StrokePoint, radius: number): Dab {
  return [point[0], point[1], radius * Math.max(MIN_PRESSURE, point[2])]
}

/**
 * The brush's dabs along the path, spaced by its spacing, each one's radius
 * following the pressure, and never more than `maxDabs`: a longer path
 * spaces them further apart.
 */
export function dabsAlong(
  points: ReadonlyArray<StrokePoint>,
  { size, spacing }: DabShape,
  maxDabs: number = MAX_DABS_PER_STROKE,
): Dab[] {
  const first = points[0]
  if (first === undefined) return []
  const radius = size / 2
  const step = Math.max(
    MIN_SPACING,
    (size * spacing) / PERCENT,
    pathLength(points) / Math.max(1, maxDabs - 1),
  )
  const placed: Dab[] = [dab(first, radius)]
  let carried = 0
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]
    const to = points[index]
    if (from === undefined || to === undefined) continue
    const span = Math.hypot(to[0] - from[0], to[1] - from[1])
    let at = step - carried
    while (at <= span) {
      const t = span === 0 ? 0 : at / span
      placed.push(
        dab(
          [
            from[0] + (to[0] - from[0]) * t,
            from[1] + (to[1] - from[1]) * t,
            from[2] + (to[2] - from[2]) * t,
          ],
          radius,
        ),
      )
      at += step
    }
    carried = span - (at - step)
  }
  return placed
}
