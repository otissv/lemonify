import { describe, expect, it } from 'vitest'

import {
  GrowingSimplifier,
  SIMPLIFY_RUN,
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

/** A path that bends and changes pressure all along, so simplifying keeps some points and drops others. */
function wavy(length: number, phase = 0): StrokePoint[] {
  return Array.from({ length }, (_, index) => [
    index * 0.7,
    50 + 30 * Math.sin(index / 9 + phase) + 4 * Math.sin(index / 2),
    0.6 + 0.4 * Math.sin(index / 23),
  ])
}

describe('a stroke simplified as it grows', () => {
  it('is the same at every move as simplifying all its points at once', () => {
    const path = wavy(900)
    const growing = new GrowingSimplifier(12)

    for (let count = 1; count <= path.length; count += 1) {
      const points = path.slice(0, count)
      expect(growing.simplify(points, count).points).toEqual(
        simplifyPoints(points, 12),
      )
    }
  })

  it('keeps the points it has settled, the very same ones at every later move, so they are not worked out again', () => {
    const path = wavy(900)
    const growing = new GrowingSimplifier(12)
    const before = growing.simplify(path.slice(0, 600), 600)

    expect(before.settled).toBeGreaterThan(0)
    expect(before.settled).toBeLessThan(before.points.length)
    for (let count = 601; count <= path.length; count += 1) {
      const after = growing.simplify(path.slice(0, count), count)
      expect(after.settled).toBeGreaterThanOrEqual(before.settled)
      for (let index = 0; index < before.settled; index += 1) {
        expect(after.points[index]).toBe(before.points[index])
      }
    }
  })

  it('leaves only its last points open to change: all but the last straight part is settled, however long the stroke is', () => {
    const path = wavy(2000)
    const growing = new GrowingSimplifier(12)

    for (let count = SIMPLIFY_RUN * 2; count <= path.length; count += 7) {
      const { points, settled } = growing.simplify(path.slice(0, count), count)
      const before = simplifyPoints(path.slice(0, count - SIMPLIFY_RUN - 1), 12)
      expect(settled).toBeGreaterThanOrEqual(before.length - 1)
      expect(points.slice(0, before.length - 1)).toEqual(before.slice(0, -1))
    }
  })

  it('ends a straight part after as many points as one may stand for, so a long straight line settles too', () => {
    const line: StrokePoint[] = Array.from({ length: 200 }, (_, index) => [
      index,
      2 * index,
      1,
    ])

    const { points, settled } = new GrowingSimplifier(10).simplify(line, 200)

    expect(points.map(([x]) => x)).toEqual([0, 64, 128, 192, 199])
    expect(settled).toBe(4)
  })

  it('settles only what comes from points that will not change', () => {
    const path = wavy(900)
    const growing = new GrowingSimplifier(12)

    const none = growing.simplify(path, 0)
    const some = growing.simplify(path, 300)

    expect(none.settled).toBe(0)
    expect(none.points).toEqual(simplifyPoints(path, 12))
    expect(some.settled).toBeGreaterThan(0)
    expect(some.points).toEqual(simplifyPoints(path, 12))
    expect(
      new GrowingSimplifier(12).simplify(path, 900).settled,
    ).toBeGreaterThan(some.settled)
  })

  it('starts again when the points it settled are no longer there', () => {
    const growing = new GrowingSimplifier(12)
    growing.simplify(wavy(900), 900)
    const other = wavy(900, 2)

    expect(growing.simplify(other, 0).points).toEqual(simplifyPoints(other, 12))
    expect(growing.simplify(other, 900).points).toEqual(
      simplifyPoints(other, 12),
    )
  })

  it('takes each move of a long stroke in moments, however long the stroke is', () => {
    const path = wavy(MAX_STROKE_POINTS)
    const points = path.slice(0, 15_000)
    const growing = new GrowingSimplifier(12)
    growing.simplify(points, points.length)
    const started = performance.now()

    for (const point of path.slice(15_000)) {
      points.push(point)
      growing.simplify(points, points.length)
    }

    expect(performance.now() - started).toBeLessThan(1000)
    expect(growing.simplify(points, points.length).points).toEqual(
      simplifyPoints(path, 12),
    )
  })
})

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
