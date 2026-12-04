import { describe, expect, it } from 'vitest'

import {
  dabsAlong,
  GrowingDabs,
  MAX_DABS_PER_STROKE,
} from '@/features/painting/dabs'
import type { StrokePoint } from '@/features/painting/stroke'

function wavy(length: number, phase = 0): StrokePoint[] {
  return Array.from({ length }, (_, index) => [
    index * 1.3,
    50 + 30 * Math.sin(index / 9 + phase),
    0.6 + 0.4 * Math.sin(index / 23),
  ])
}

const SHAPE = { size: 12, spacing: 25 }
/** How many of a growing path's last points may still change in these tests. */
const UNSETTLED = 40

describe('the dabs along a stroke as it grows', () => {
  it('are the same at every move as the dabs along all its points at once', () => {
    const path = wavy(600)
    const growing = new GrowingDabs(SHAPE)

    for (let count = 1; count <= path.length; count += 1) {
      const points = path.slice(0, count)
      const { settled, rest } = growing.along(
        points,
        Math.max(0, count - UNSETTLED),
      )
      expect([...settled, ...rest]).toEqual(dabsAlong(points, SHAPE))
    }
  })

  it('keep the dabs of the settled points, the very same ones at every later move, so they are not worked out again', () => {
    const path = wavy(600)
    const growing = new GrowingDabs(SHAPE)
    const before = [...growing.along(path.slice(0, 300), 260).settled]

    expect(before.length).toBeGreaterThan(100)
    for (let count = 301; count <= path.length; count += 1) {
      const { settled } = growing.along(path.slice(0, count), count - UNSETTLED)
      for (const [index, dab] of before.entries()) {
        expect(settled[index]).toBe(dab)
      }
    }
  })

  it('are spaced further apart once the stroke is too long for the most dabs allowed, as at once', () => {
    const path = wavy(600)
    const growing = new GrowingDabs(SHAPE, 50)

    for (let count = 1; count <= path.length; count += 7) {
      const points = path.slice(0, count)
      const { settled, rest } = growing.along(points, count)
      const dabs = [...settled, ...rest]
      expect(dabs).toEqual(dabsAlong(points, SHAPE, 50))
      expect(dabs.length).toBeLessThanOrEqual(51)
    }
  })

  it('start again when the points they settled are no longer there', () => {
    const growing = new GrowingDabs(SHAPE)
    growing.along(wavy(600), 600)
    const other = wavy(600, 2)

    const fewer = growing.along(other, 0)
    expect([...fewer.settled, ...fewer.rest]).toEqual(dabsAlong(other, SHAPE))
    const changed = growing.along(other, 600)
    expect([...changed.settled, ...changed.rest]).toEqual(
      dabsAlong(other, SHAPE),
    )
  })

  it('are none for no points', () => {
    expect(new GrowingDabs(SHAPE).along([], 0)).toEqual({
      settled: [],
      rest: [],
    })
  })
})

describe('the dabs along a stroke', () => {
  it('starts with a dab at the first point', () => {
    expect(dabsAlong([[5, 6, 1]], { size: 10, spacing: 25 })).toEqual([
      [5, 6, 5],
    ])
  })

  it('spaces dabs by the spacing, a share of the size, carrying the remainder over the corners', () => {
    const dabs = dabsAlong(
      [
        [0, 0, 1],
        [3, 0, 1],
        [3, 4, 1],
      ],
      { size: 10, spacing: 25 },
    )

    expect(dabs).toEqual([
      [0, 0, 5],
      [2.5, 0, 5],
      [3, 2, 5],
    ])
  })

  it('narrows each dab with the pressure, never below a twentieth of the brush', () => {
    const dabs = dabsAlong(
      [
        [0, 0, 0],
        [10, 0, 1],
      ],
      { size: 10, spacing: 50 },
    )

    expect(dabs.map(([, , radius]) => radius)).toEqual([0.25, 2.5, 5])
  })

  it('spaces the dabs of a long stroke further apart, so it is drawn with at most the most dabs allowed', () => {
    const dabs = dabsAlong(
      [
        [0, 0, 1],
        [1_000_000, 0, 1],
      ],
      { size: 1, spacing: 1 },
    )

    expect(dabs.length).toBeLessThanOrEqual(MAX_DABS_PER_STROKE)
    expect(dabs.length).toBeGreaterThan(MAX_DABS_PER_STROKE - 2)
  })
})
