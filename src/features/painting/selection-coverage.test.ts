import { describe, expect, it } from 'vitest'

import type { Selection } from './selection'
import { selectionCoverage } from './selection-coverage'
import type { Stroke } from './stroke'

const CLIP: Stroke['clip'] = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
]
const ONE = { x: 1, y: 1 }
const BOX = { left: 0, top: 0, right: 10, bottom: 10 }

function rect(
  from: [number, number],
  to: [number, number],
  mode: 'add' | 'subtract' | 'intersect' = 'add',
) {
  return {
    op: 'shape',
    mode,
    strength: 100,
    shape: { kind: 'rectangle', from, to },
  } as const
}

function at(coverage: Uint8Array, x: number, y: number, width = 10): number {
  return coverage[y * width + x] ?? -1
}

describe('how much a selection covers each pixel (painting decision 41)', () => {
  it('covers a rectangle wholly inside and nothing outside', () => {
    const coverage = selectionCoverage(
      { steps: [rect([2, 2], [6, 6])] },
      CLIP,
      ONE,
      BOX,
    )

    expect(at(coverage, 3, 3)).toBe(255)
    expect(at(coverage, 1, 3)).toBe(0)
    expect(at(coverage, 6, 3)).toBe(0)
  })

  it('adds, takes away and intersects shapes in order', () => {
    const selection: Selection = {
      steps: [
        rect([0, 0], [6, 6]),
        rect([4, 4], [10, 10]),
        rect([2, 2], [8, 8], 'subtract'),
      ],
    }
    const coverage = selectionCoverage(selection, CLIP, ONE, BOX)

    expect(at(coverage, 1, 1)).toBe(255)
    expect(at(coverage, 9, 9)).toBe(255)
    expect(at(coverage, 5, 5)).toBe(0)
    const kept = selectionCoverage(
      { steps: [rect([0, 0], [6, 6]), rect([4, 4], [10, 10], 'intersect')] },
      CLIP,
      ONE,
      BOX,
    )
    expect(at(kept, 5, 5)).toBe(255)
    expect(at(kept, 1, 1)).toBe(0)
  })

  it('covers a wand area by its runs', () => {
    const coverage = selectionCoverage(
      {
        steps: [
          {
            op: 'shape',
            mode: 'add',
            strength: 100,
            shape: { kind: 'area', area: { top: 3, rows: [[1, 3, 5, 6]] } },
          },
        ],
      },
      CLIP,
      ONE,
      BOX,
    )

    expect([
      at(coverage, 1, 3),
      at(coverage, 2, 3),
      at(coverage, 3, 3),
      at(coverage, 5, 3),
    ]).toEqual([255, 255, 0, 255])
    expect(at(coverage, 1, 4)).toBe(0)
  })

  it('inverts within the part of the layer over the canvas', () => {
    const coverage = selectionCoverage(
      { steps: [rect([2, 2], [6, 6]), { op: 'invert' }] },
      CLIP,
      ONE,
      {
        left: -2,
        top: 0,
        right: 10,
        bottom: 10,
      },
    )

    expect(at(coverage, 5, 3, 12)).toBe(0)
    expect(at(coverage, 3, 3, 12)).toBe(255)
    expect(at(coverage, 0, 3, 12)).toBe(0)
  })

  it('grows and shrinks by whole pixels', () => {
    const grown = selectionCoverage(
      { steps: [rect([4, 4], [6, 6]), { op: 'grow', by: 2 }] },
      CLIP,
      ONE,
      BOX,
    )
    const shrunk = selectionCoverage(
      { steps: [rect([2, 2], [8, 8]), { op: 'grow', by: -2 }] },
      CLIP,
      ONE,
      BOX,
    )

    expect(at(grown, 2, 2)).toBe(255)
    expect(at(grown, 1, 4)).toBe(0)
    expect(at(shrunk, 4, 4)).toBe(255)
    expect(at(shrunk, 3, 4)).toBe(0)
  })

  it('softens the edge when feathered, keeping the middle and the far outside', () => {
    const wide: Stroke['clip'] = [
      [-100, -100],
      [100, -100],
      [100, 100],
      [-100, 100],
    ]
    const box = { left: -20, top: 0, right: 40, bottom: 1 }
    const coverage = selectionCoverage(
      { steps: [rect([0, -50], [20, 50]), { op: 'feather', radius: 3 }] },
      wide,
      ONE,
      box,
    )
    const edge = at(coverage, 20, 0, 60)

    expect(at(coverage, 30, 0, 60)).toBe(255)
    expect(at(coverage, 0, 0, 60)).toBe(0)
    expect(edge).toBeGreaterThan(60)
    expect(edge).toBeLessThan(195)
    expect(at(coverage, 19, 0, 60)).toBeLessThan(at(coverage, 21, 0, 60))
  })

  it('works out a part drawn smaller from the layer coordinates', () => {
    const coverage = selectionCoverage(
      { steps: [rect([2, 2], [6, 6])] },
      CLIP,
      { x: 0.5, y: 0.5 },
      {
        left: 0,
        top: 0,
        right: 5,
        bottom: 5,
      },
    )

    expect(at(coverage, 1, 1, 5)).toBe(255)
    expect(at(coverage, 3, 1, 5)).toBe(0)
  })

  it('gives the same numbers for the same part, however it is asked for', () => {
    const selection: Selection = {
      steps: [rect([1, 1], [9, 7]), { op: 'feather', radius: 2 }],
    }
    const whole = selectionCoverage(selection, CLIP, ONE, BOX)
    const part = selectionCoverage(selection, CLIP, ONE, {
      left: 3,
      top: 2,
      right: 7,
      bottom: 5,
    })

    for (let y = 2; y < 5; y += 1) {
      for (let x = 3; x < 7; x += 1)
        expect(at(part, x - 3, y - 2, 4)).toBe(at(whole, x, y))
    }
  })
})

describe("a selection part's strength (masks decision 19)", () => {
  it('moves each pixel only part of the way a part at full strength would', () => {
    const half = { ...rect([2, 2], [6, 6]), strength: 50 }
    const added = selectionCoverage({ steps: [half] }, CLIP, ONE, BOX)
    const taken = selectionCoverage(
      { steps: [rect([0, 0], [10, 10]), { ...half, mode: 'subtract' }] },
      CLIP,
      ONE,
      BOX,
    )
    const kept = selectionCoverage(
      { steps: [rect([0, 0], [10, 10]), { ...half, mode: 'intersect' }] },
      CLIP,
      ONE,
      BOX,
    )

    expect(at(added, 3, 3)).toBe(128)
    expect(at(added, 8, 8)).toBe(0)
    expect(at(taken, 3, 3)).toBe(128)
    expect(at(taken, 8, 8)).toBe(255)
    expect(at(kept, 3, 3)).toBe(255)
    expect(at(kept, 8, 8)).toBe(128)
  })

  it('changes nothing at strength 0', () => {
    const coverage = selectionCoverage(
      {
        steps: [
          rect([0, 0], [10, 10]),
          { ...rect([2, 2], [6, 6], 'subtract'), strength: 0 },
        ],
      },
      CLIP,
      ONE,
      BOX,
    )

    expect(at(coverage, 3, 3)).toBe(255)
  })

  it('works the Select and Mask steps on the grid: contrast hardens a feathered edge, shift edge moves it out', () => {
    const wide: Stroke['clip'] = [
      [-100, -100],
      [100, -100],
      [100, 100],
      [-100, 100],
    ]
    const box = { left: -20, top: 0, right: 40, bottom: 1 }
    const soft: Selection = {
      steps: [
        {
          op: 'shape',
          mode: 'add',
          strength: 100,
          shape: { kind: 'rectangle', from: [0, -50], to: [20, 50] },
        },
        { op: 'feather', radius: 6 },
      ],
    }
    const feathered = selectionCoverage(soft, wide, ONE, box)
    const hard = selectionCoverage(
      { steps: [...soft.steps, { op: 'contrast', amount: 100 }] },
      wide,
      ONE,
      box,
    )
    const shifted = selectionCoverage(
      { steps: [...soft.steps, { op: 'shift-edge', by: 60 }] },
      wide,
      ONE,
      box,
    )

    const justOutside = 20 - 1
    const justInside = 20 + 1
    expect(at(feathered, justOutside, 0, 60)).toBeGreaterThan(0)
    expect(at(feathered, justOutside, 0, 60)).toBeLessThan(255)
    expect(at(hard, justOutside, 0, 60)).toBe(0)
    expect(at(hard, justInside, 0, 60)).toBe(255)
    expect(at(shifted, justOutside, 0, 60)).toBeGreaterThan(
      at(feathered, justOutside, 0, 60),
    )
  })
})
