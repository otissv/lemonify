import { describe, expect, it } from 'vitest'

import {
  SIMPLIFY_TOLERANCE,
  simplifyPoints,
} from '@/features/painting/simplify-stroke'
import { MAX_STROKE_POINTS } from '@/features/painting/stroke'
import type { StrokePoint } from '@/features/painting/stroke'

/** The distance from a point to the nearest place on the polyline. */
function distanceToPath(
  point: StrokePoint,
  path: ReadonlyArray<StrokePoint>,
): number {
  let best = Number.POSITIVE_INFINITY
  for (let index = 1; index < path.length; index += 1) {
    const [ax, ay] = path[index - 1] ?? [0, 0]
    const [bx, by] = path[index] ?? [0, 0]
    const dx = bx - ax
    const dy = by - ay
    const length = dx * dx + dy * dy
    const t =
      length === 0
        ? 0
        : Math.max(
            0,
            Math.min(1, ((point[0] - ax) * dx + (point[1] - ay) * dy) / length),
          )
    best = Math.min(
      best,
      Math.hypot(point[0] - (ax + t * dx), point[1] - (ay + t * dy)),
    )
  }
  return best
}

describe('simplifyPoints', () => {
  it('simplifies the longest stroke allowed in moments, even one where no point can be dropped', () => {
    const zigzag: StrokePoint[] = Array.from(
      { length: MAX_STROKE_POINTS },
      (_, index) => [index / 10, (index % 2) * 40, 1],
    )
    const started = performance.now()

    const kept = simplifyPoints(zigzag, 10)

    expect(kept.length).toBeGreaterThan(MAX_STROKE_POINTS / 2)
    expect(performance.now() - started).toBeLessThan(2000)
  })

  it('drops points on a straight line, keeping its ends', () => {
    const line: StrokePoint[] = Array.from({ length: 50 }, (_, index) => [
      index,
      2 * index,
      1,
    ])

    expect(simplifyPoints(line, 10)).toEqual([
      [0, 0, 1],
      [49, 98, 1],
    ])
  })

  it('never moves the shape further than the tolerance', () => {
    const curve: StrokePoint[] = Array.from({ length: 400 }, (_, index) => {
      const angle = index / 40
      return [100 + 80 * Math.cos(angle), 100 + 80 * Math.sin(angle), 1]
    })

    const kept = simplifyPoints(curve, 10)

    expect(kept.length).toBeLessThan(curve.length / 4)
    for (const point of curve) {
      expect(distanceToPath(point, kept)).toBeLessThanOrEqual(
        SIMPLIFY_TOLERANCE + 0.01,
      )
    }
  })

  it('keeps the points where the pressure changes, so the width follows the pen', () => {
    const line: StrokePoint[] = Array.from({ length: 21 }, (_, index) => [
      index,
      0,
      index === 10 ? 1 : 0.2,
    ])

    expect(simplifyPoints(line, 40).map(([x]) => x)).toContain(10)
  })

  it('packs coordinates to hundredths of a pixel and pressure to thousandths', () => {
    expect(simplifyPoints([[1.23456, 2.34567, 0.123456]], 10)).toEqual([
      [1.23, 2.35, 0.123],
    ])
  })
})
