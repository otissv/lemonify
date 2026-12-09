import { describe, expect, it } from 'vitest'

import { areaPixels } from './area-paint'
import { fillCoverage, polygonCoverage } from './fill-coverage'
import type { FillStroke } from './stroke'

const WIDE: FillStroke['clip'] = [
  [-1000, -1000],
  [1000, -1000],
  [1000, 1000],
  [-1000, 1000],
]

function fill(outline: FillStroke['outline'], clip = WIDE): FillStroke {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    tool: 'fill',
    colour: '#336699',
    opacity: 100,
    outline,
    clip,
  }
}

const SQUARE = fill([
  [2, 2],
  [6, 2],
  [6, 6],
  [2, 6],
])

function at(coverage: Uint8Array, width: number, x: number, y: number): number {
  return coverage[y * width + x] ?? -1
}

describe('how much a fill covers each pixel', () => {
  it('covers the pixels wholly inside it and nothing outside', () => {
    const coverage = fillCoverage(
      SQUARE,
      { x: 1, y: 1 },
      { left: 0, top: 0, right: 8, bottom: 8 },
    )

    expect(at(coverage, 8, 3, 3)).toBe(255)
    expect(at(coverage, 8, 5, 5)).toBe(255)
    expect(at(coverage, 8, 1, 3)).toBe(0)
    expect(at(coverage, 8, 6, 3)).toBe(0)
  })

  it('covers a pixel its edge cuts by how much of it is inside', () => {
    const half = fill([
      [0, 0],
      [2.5, 0],
      [2.5, 4],
      [0, 4],
    ])

    const coverage = fillCoverage(
      half,
      { x: 1, y: 1 },
      { left: 0, top: 0, right: 4, bottom: 4 },
    )

    expect(at(coverage, 4, 2, 1)).toBe(128)
  })

  it("is drawn at the layer's scale and in the pixels of the part asked for", () => {
    const coverage = fillCoverage(
      SQUARE,
      { x: 2, y: 2 },
      { left: 4, top: 4, right: 12, bottom: 12 },
    )

    expect(at(coverage, 8, 0, 0)).toBe(255)
    expect(at(coverage, 8, 7, 7)).toBe(255)
    expect(coverage).toHaveLength(64)
  })

  it('fills by the non-zero rule, so a loop drawn twice round is still covered once', () => {
    const twice = fill([
      [2, 2],
      [6, 2],
      [6, 6],
      [2, 6],
      [2, 2],
      [6, 2],
      [6, 6],
      [2, 6],
    ])

    const coverage = fillCoverage(
      twice,
      { x: 1, y: 1 },
      { left: 0, top: 0, right: 8, bottom: 8 },
    )

    expect(at(coverage, 8, 4, 4)).toBe(255)
  })

  it("is cut to the stroke's clip", () => {
    const clipped = fill(SQUARE.outline, [
      [0, 0],
      [4, 0],
      [4, 8],
      [0, 8],
    ])

    const coverage = fillCoverage(
      clipped,
      { x: 1, y: 1 },
      { left: 0, top: 0, right: 8, bottom: 8 },
    )

    expect(at(coverage, 8, 3, 3)).toBe(255)
    expect(at(coverage, 8, 5, 3)).toBe(0)
  })

  it('gives the pixels as the engines lay them: the colour premultiplied by the coverage, in whole levels', () => {
    const pixels = areaPixels(
      SQUARE,
      { x: 1, y: 1 },
      { left: 0, top: 0, right: 8, bottom: 8 },
    )

    const inside = (3 * 8 + 3) * 4
    expect([...pixels.subarray(inside, inside + 4)]).toEqual([
      0x33, 0x66, 0x99, 255,
    ])
    const outside = (0 * 8 + 0) * 4
    expect([...pixels.subarray(outside, outside + 4)]).toEqual([0, 0, 0, 0])
  })
})

describe('how much a level rectangle covers each pixel', () => {
  const RECTANGLES: ReadonlyArray<readonly [number, number, number, number]> = [
    [0, 0, 40, 30],
    [2.3, 1.7, 17.9, 22.05],
    [-5.5, -3.25, 12.4, 9.6],
    [10.01, 12.99, 55, 41],
    [7, 7, 7.4, 7.2],
    [3.5, 4.5, 3.5, 20],
  ]

  it('gives exactly what the sampled rows give, either way round', () => {
    for (const [left, top, right, bottom] of RECTANGLES) {
      const clockwise = polygonCoverage(
        [
          [left, top],
          [right, top],
          [right, bottom],
          [left, bottom],
        ],
        40,
        30,
      )
      const anticlockwise = polygonCoverage(
        [
          [left, top],
          [left, bottom],
          [right, bottom],
          [right, top],
        ],
        40,
        30,
      )
      const sampled = polygonCoverage(
        [
          [left, top],
          [(left + right) / 2, top],
          [right, top],
          [right, bottom],
          [left, bottom],
        ],
        40,
        30,
      )
      expect(clockwise).toEqual(sampled)
      expect(anticlockwise).toEqual(sampled)
    }
  })
})
