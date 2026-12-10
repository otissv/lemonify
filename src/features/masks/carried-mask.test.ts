import { describe, expect, it } from 'vitest'

import {
  carriedMaskCoverage,
  carriedMaskScale,
} from '@/features/masks/carried-mask'
import type { CarriedMask } from '@/features/painting/stroke'

const NONE = { images: new Map() }
const ONE = { x: 1, y: 1 }
const BOX = { left: 0, top: 0, right: 40, bottom: 20 }
const LEFT: CarriedMask = {
  mask: {
    density: 100,
    steps: [
      {
        op: 'shape',
        mode: 'add',
        strength: 100,
        shape: { kind: 'rectangle', from: [0, 0], to: [20, 20] },
      },
    ],
  },
  canvas: { width: 40, height: 20 },
}

function at(shown: Uint8Array, x: number, y = 10, width = 40): number {
  return shown[y * width + x] ?? -1
}

describe('how much a carried mask shows of a layer (masks decision 16)', () => {
  it("shows where a mask that followed the layer shows, in the layer's own coordinates", () => {
    const shown = carriedMaskCoverage(LEFT, NONE, ONE, BOX)

    expect(at(shown, 5)).toBe(255)
    expect(at(shown, 30)).toBe(0)
  })

  it('shows partly where the mask is grey', () => {
    const shown = carriedMaskCoverage(
      { ...LEFT, mask: { ...LEFT.mask, density: 50 } },
      NONE,
      ONE,
      BOX,
    )

    expect(at(shown, 5)).toBe(255)
    expect(at(shown, 30)).toBe(128)
  })

  it('shows where a mask pinned to the canvas showed the layer where it then lay', () => {
    const moved: CarriedMask = {
      ...LEFT,
      over: [
        [-10, 0],
        [30, 0],
        [30, 20],
        [-10, 20],
      ],
    }
    const box = { left: -10, top: 0, right: 30, bottom: 20 }

    const shown = carriedMaskCoverage(moved, NONE, ONE, box)

    expect(at(shown, 5)).toBe(255)
    expect(at(shown, 15)).toBe(255)
    expect(at(shown, 25)).toBe(0)
    expect(at(shown, 35)).toBe(0)
  })

  it('is worked out at the scale the painting is drawn at, and over a scaled layer at the scale the canvas was', () => {
    const half = carriedMaskCoverage(
      LEFT,
      NONE,
      { x: 0.5, y: 0.5 },
      { left: 0, top: 0, right: 20, bottom: 10 },
    )
    const doubled: CarriedMask = {
      ...LEFT,
      over: [
        [0, 0],
        [80, 0],
        [80, 40],
        [0, 40],
      ],
    }

    expect(at(half, 5, 5, 20)).toBe(255)
    expect(at(half, 15, 5, 20)).toBe(0)
    expect(carriedMaskScale(LEFT, ONE)).toEqual(ONE)
    expect(carriedMaskScale(doubled, ONE)).toEqual({ x: 2, y: 2 })
  })
})
