import { describe, expect, it } from 'vitest'

import {
  dabCount,
  dabsBetween,
  StrokeDrawKind,
} from '@/features/render-engine/stroke-draws'
import type { LayDraw } from '@/features/render-engine/stroke-draws'

function draw(dabs: number[], rest?: number[]): LayDraw {
  return {
    kind: StrokeDrawKind.Lay,
    erase: false,
    colour: [1, 0, 0],
    hardness: 1,
    flow: 1,
    opacity: 1,
    clip: [0, 0, 1, 0, 1, 1, 0, 1],
    dabs: new Float32Array(dabs),
    ...(rest === undefined ? {} : { rest: new Float32Array(rest) }),
  }
}

describe('the dabs of a paint or eraser stroke', () => {
  const split = draw([1, 1, 1, 1, 2, 2, 1, 1], [3, 3, 1, 1])

  it('counts its settled dabs and the rest after them', () => {
    expect(dabCount(split)).toBe(3)
    expect(dabCount(draw([1, 1, 1, 1]))).toBe(1)
  })

  it('gives its dabs between two places as one list, across the settled ones and the rest', () => {
    expect([...dabsBetween(split, 0)]).toEqual([
      1, 1, 1, 1, 2, 2, 1, 1, 3, 3, 1, 1,
    ])
    expect([...dabsBetween(split, 1, 2)]).toEqual([2, 2, 1, 1])
    expect([...dabsBetween(split, 2)]).toEqual([3, 3, 1, 1])
    expect([...dabsBetween(split, 1)]).toEqual([2, 2, 1, 1, 3, 3, 1, 1])
    expect([...dabsBetween(split, 3)]).toEqual([])
  })

  it('gives numbers of their own, so drawing them never changes the stroke', () => {
    const numbers = dabsBetween(split, 0, 2)
    numbers[0] = 9
    expect(split.dabs[0]).toBe(1)
  })
})
