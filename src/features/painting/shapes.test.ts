import { describe, expect, it } from 'vitest'

import {
  isClosedShape,
  MAX_SHAPE_CORNERS,
  ShapeSchema,
  shapeCorners,
  shapePath,
} from './shapes'
import type { Shape } from './shapes'

type Point = [number, number]

function distanceToSegment(
  [x, y]: Point,
  [ax, ay]: Point,
  [bx, by]: Point,
): number {
  const dx = bx - ax
  const dy = by - ay
  const lengthSquared = dx * dx + dy * dy
  const along =
    lengthSquared === 0
      ? 0
      : Math.min(
          1,
          Math.max(0, ((x - ax) * dx + (y - ay) * dy) / lengthSquared),
        )
  return Math.hypot(x - (ax + dx * along), y - (ay + dy * along))
}

describe('shapes (agent painting decisions 3 and 4)', () => {
  it('draws a line from one end to the other', () => {
    expect(shapePath({ kind: 'line', from: [1, 2], to: [30, 40] })).toEqual([
      [1, 2],
      [30, 40],
    ])
  })

  it('draws a polyline through its points, back to the first when closed', () => {
    const points: Point[] = [
      [0, 0],
      [10, 0],
      [10, 10],
    ]
    expect(shapePath({ kind: 'polyline', points, closed: false })).toEqual(
      points,
    )
    expect(shapePath({ kind: 'polyline', points, closed: true })).toEqual([
      ...points,
      [0, 0],
    ])
  })

  it('draws a rectangle round its four corners from either pair of opposite corners, closed', () => {
    const path = shapePath({ kind: 'rectangle', from: [20, 30], to: [5, 10] })

    expect(path).toEqual([
      [5, 10],
      [20, 10],
      [20, 30],
      [5, 30],
      [5, 10],
    ])
  })

  it('draws an ellipse as corners on it, near enough that no edge strays from it by a tenth of a pixel', () => {
    const shape: Shape = { kind: 'ellipse', centre: [50, 40], radii: [30, 12] }

    const path = shapePath(shape)

    expect(path[0]).toEqual(path.at(-1))
    for (const [x, y] of path) {
      expect(((x - 50) / 30) ** 2 + ((y - 40) / 12) ** 2).toBeCloseTo(1, 6)
    }
    for (let index = 1; index < path.length; index += 1) {
      const a = path[index - 1] ?? [0, 0]
      const b = path[index] ?? [0, 0]
      const angle = Math.atan2(
        ((a[1] + b[1]) / 2 - 40) / 12,
        ((a[0] + b[0]) / 2 - 50) / 30,
      )
      const onEllipse: Point = [
        50 + 30 * Math.cos(angle),
        40 + 12 * Math.sin(angle),
      ]
      expect(distanceToSegment(onEllipse, a, b)).toBeLessThan(0.1)
    }
  })

  it('draws a curve from its start to its end, near its Bézier everywhere', () => {
    const shape: Shape = {
      kind: 'curve',
      from: [0, 0],
      control1: [0, 100],
      control2: [100, 100],
      to: [100, 0],
    }

    const path = shapePath(shape)

    expect(path[0]).toEqual([0, 0])
    expect(path.at(-1)).toEqual([100, 0])
    for (let step = 0; step <= 50; step += 1) {
      const t = step / 50
      const u = 1 - t
      const onCurve: Point = [
        3 * u * t * t * 100 + t * t * t * 100,
        3 * u * u * t * 100 + 3 * u * t * t * 100,
      ]
      let nearest = Number.POSITIVE_INFINITY
      for (let index = 1; index < path.length; index += 1) {
        nearest = Math.min(
          nearest,
          distanceToSegment(
            onCurve,
            path[index - 1] ?? [0, 0],
            path[index] ?? [0, 0],
          ),
        )
      }
      expect(nearest).toBeLessThan(0.1)
    }
  })

  it('never has more corners than a stroke may carry, however big the shape', () => {
    const path = shapePath({
      kind: 'ellipse',
      centre: [0, 0],
      radii: [900_000, 900_000],
    })

    expect(path.length).toBeLessThanOrEqual(MAX_SHAPE_CORNERS + 1)
  })

  it('says which shapes are closed and can be filled', () => {
    expect(isClosedShape({ kind: 'rectangle', from: [0, 0], to: [1, 1] })).toBe(
      true,
    )
    expect(
      isClosedShape({ kind: 'ellipse', centre: [0, 0], radii: [1, 1] }),
    ).toBe(true)
    expect(
      isClosedShape({
        kind: 'polyline',
        points: [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
        closed: true,
      }),
    ).toBe(true)
    expect(
      isClosedShape({
        kind: 'polyline',
        points: [
          [0, 0],
          [1, 0],
        ],
        closed: false,
      }),
    ).toBe(false)
    expect(isClosedShape({ kind: 'line', from: [0, 0], to: [1, 1] })).toBe(
      false,
    )
  })

  it("gives a closed shape's corners once each, for a fill", () => {
    expect(
      shapeCorners({ kind: 'rectangle', from: [0, 0], to: [4, 2] }),
    ).toEqual([
      [0, 0],
      [4, 0],
      [4, 2],
      [0, 2],
    ])
  })

  it('refuses the corners of a shape that is not closed', () => {
    expect(() =>
      shapeCorners({ kind: 'line', from: [0, 0], to: [1, 1] }),
    ).toThrow(
      'Only a rectangle, an ellipse or a closed polyline can be filled.',
    )
  })

  it('names the field of a shape that is not valid', () => {
    const checked = ShapeSchema.safeParse({
      kind: 'ellipse',
      centre: [0, 0],
      radii: [0, 4],
    })

    expect(checked.success).toBe(false)
    expect(checked.error?.issues[0]?.path).toEqual(['radii', 0])
  })

  it('refuses a closed polyline with fewer than three points', () => {
    const checked = ShapeSchema.safeParse({
      kind: 'polyline',
      points: [
        [0, 0],
        [1, 1],
      ],
      closed: true,
    })

    expect(checked.success).toBe(false)
  })
})
