import { describe, expect, it } from 'vitest'

import { emptyGrid } from '@/features/painting/coverage-grid'
import type { Grid } from '@/features/painting/coverage-grid'
import {
  contrasted,
  shiftedEdge,
  smoothed,
} from '@/features/painting/edge-refinement'

function lineOf(values: number[]): Grid {
  const grid = emptyGrid({ left: 0, top: 0, right: values.length, bottom: 1 })
  grid.values.set(values)
  return grid
}

function valuesOf(grid: Grid): number[] {
  return Array.from(grid.values, (value) => Math.round(value * 1000) / 1000)
}

describe("refining a selection's or a mask's edge (Select and Mask, masks decision 13)", () => {
  it('sharpens a soft edge with contrast, about the middle grey, keeping black and white', () => {
    const half = lineOf([0, 0.25, 0.5, 0.75, 1])
    contrasted(half, 50)
    expect(valuesOf(half)).toEqual([0, 0, 0.5, 1, 1])

    const some = lineOf([0, 0.4, 0.6, 1])
    contrasted(some, 50)
    expect(valuesOf(some)).toEqual([0, 0.3, 0.7, 1])

    const full = lineOf([0.2, 0.49, 0.5, 0.9])
    contrasted(full, 100)
    expect(valuesOf(full)).toEqual([0, 0, 1, 1])
  })

  it('moves a soft edge out with a positive shift and in with a negative one, keeping black and white', () => {
    const out = lineOf([0, 0.25, 0.5, 1])
    shiftedEdge(out, 50)
    const [, quarter = 0, middle = 0] = out.values
    expect(out.values[0]).toBe(0)
    expect(out.values[3]).toBe(1)
    expect(quarter).toBeGreaterThan(0.25)
    expect(middle).toBeGreaterThan(0.5)

    const inward = lineOf([0, 0.25, 0.5, 1])
    shiftedEdge(inward, -50)
    expect(inward.values[1]).toBeLessThan(0.25)
    expect(inward.values[2]).toBeLessThan(0.5)
    expect(inward.values[3]).toBe(1)
  })

  it('smooths a jagged edge, taking away a one-pixel notch and a one-pixel spur, and leaves it hard', () => {
    const notched = lineOf([0, 0, 0, 1, 1, 1, 0, 1, 1, 1, 0, 0, 0])
    smoothed(notched, 2, 2)
    expect(notched.values[6]).toBe(1)

    const spurred = lineOf([0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0])
    smoothed(spurred, 2, 2)
    expect(spurred.values[6]).toBe(0)

    for (const value of notched.values) expect([0, 1]).toContain(value)
  })
})
