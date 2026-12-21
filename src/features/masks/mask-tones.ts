import type { MaskStep } from '@/features/masks/mask'
import type { Grid } from '@/features/painting/coverage-grid'
import { BYTE_MAX, PERCENT, clamp } from '@/lib/numbers'

type Levels = Extract<MaskStep, { op: 'levels' }>
type Curve = Extract<MaskStep, { op: 'curves' }>['points']

/** Photoshop's Levels: the input black and white points stretched to 0 and 1, bent by the gamma, then put between the output points. */
export function applyLevels(grid: Grid, levels: Levels): void {
  const inputBlack = levels.inputBlack / BYTE_MAX
  const inputRange = (levels.inputWhite - levels.inputBlack) / BYTE_MAX
  const outputBlack = levels.outputBlack / BYTE_MAX
  const outputRange = (levels.outputWhite - levels.outputBlack) / BYTE_MAX
  const power = 1 / levels.gamma
  const { values } = grid
  for (let index = 0; index < values.length; index += 1) {
    const stretched = clamp(
      ((values[index] ?? 0) - inputBlack) / inputRange,
      0,
      1,
    )
    values[index] = outputBlack + stretched ** power * outputRange
  }
}

/** The slopes of a monotone cubic through the points (Fritsch and Carlson), so the curve never overshoots between them. */
function curveSlopes(xs: number[], ys: number[]): number[] {
  const count = xs.length
  const secants: number[] = []
  for (let index = 0; index < count - 1; index += 1)
    secants.push(
      ((ys[index + 1] ?? 0) - (ys[index] ?? 0)) /
        ((xs[index + 1] ?? 0) - (xs[index] ?? 0)),
    )
  const slopes: number[] = [secants[0] ?? 0]
  for (let index = 1; index < count - 1; index += 1) {
    const before = secants[index - 1] ?? 0
    const after = secants[index] ?? 0
    slopes.push(before * after <= 0 ? 0 : (before + after) / 2)
  }
  slopes.push(secants[count - 2] ?? 0)
  for (let index = 0; index < count - 1; index += 1) {
    const secant = secants[index] ?? 0
    if (secant === 0) {
      slopes[index] = 0
      slopes[index + 1] = 0
      continue
    }
    const a = (slopes[index] ?? 0) / secant
    const b = (slopes[index + 1] ?? 0) / secant
    const length = Math.hypot(a, b)
    if (length > 3) {
      slopes[index] = (3 * a * secant) / length
      slopes[index + 1] = (3 * b * secant) / length
    }
  }
  return slopes
}

/** The curve's value at `x`, flat beyond its first and last points. */
function curveAt(
  x: number,
  xs: number[],
  ys: number[],
  slopes: number[],
): number {
  const last = xs.length - 1
  if (x <= (xs[0] ?? 0)) return ys[0] ?? 0
  if (x >= (xs[last] ?? 0)) return ys[last] ?? 0
  let index = 0
  while (x > (xs[index + 1] ?? 0)) index += 1
  const x0 = xs[index] ?? 0
  const width = (xs[index + 1] ?? 0) - x0
  const t = (x - x0) / width
  const t2 = t * t
  const t3 = t2 * t
  return (
    (2 * t3 - 3 * t2 + 1) * (ys[index] ?? 0) +
    (t3 - 2 * t2 + t) * width * (slopes[index] ?? 0) +
    (-2 * t3 + 3 * t2) * (ys[index + 1] ?? 0) +
    (t3 - t2) * width * (slopes[index + 1] ?? 0)
  )
}

/** Photoshop's Curves: each grey mapped through a smooth curve that passes through every point. */
export function applyCurves(grid: Grid, points: Curve): void {
  const xs: number[] = []
  const ys: number[] = []
  for (const [x, y] of points) {
    xs.push(x / BYTE_MAX)
    ys.push(y / BYTE_MAX)
  }
  const slopes = curveSlopes(xs, ys)
  const { values } = grid
  for (let index = 0; index < values.length; index += 1)
    values[index] = clamp(curveAt(values[index] ?? 0, xs, ys, slopes), 0, 1)
}

/** Photoshop's mask density: below 100% the whole mask hides less, and at 0% it hides nothing. */
export function applyDensity(grid: Grid, density: number): void {
  if (density === PERCENT) return
  const share = density / PERCENT
  const { values } = grid
  for (let index = 0; index < values.length; index += 1)
    values[index] = 1 - share * (1 - clamp(values[index] ?? 0, 0, 1))
}
