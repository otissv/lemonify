import { describe, expect, it } from 'vitest'

import {
  appliedMaskClearing,
  appliedMaskScale,
} from '@/features/masks/applied-mask'
import type { AppliedMask } from '@/features/painting/stroke'

const NONE = { images: new Map() }
const ONE = { x: 1, y: 1 }
const BOX = { left: 0, top: 0, right: 40, bottom: 20 }
const LEFT: AppliedMask = {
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

function at(cleared: Uint8Array, x: number, y = 10, width = 40): number {
  return cleared[y * width + x] ?? -1
}

describe('how much an applied mask clears of a layer (masks decision 15)', () => {
  it("clears where a mask that followed the layer hid it, in the layer's own coordinates", () => {
    const cleared = appliedMaskClearing(LEFT, NONE, ONE, BOX)

    expect(at(cleared, 5)).toBe(0)
    expect(at(cleared, 30)).toBe(255)
  })

  it('clears partly where the mask was grey', () => {
    const cleared = appliedMaskClearing(
      { ...LEFT, mask: { ...LEFT.mask, density: 50 } },
      NONE,
      ONE,
      BOX,
    )

    expect(at(cleared, 5)).toBe(0)
    expect(at(cleared, 30)).toBe(127)
  })

  it('clears where a mask pinned to the canvas hid the layer where it then lay', () => {
    const moved: AppliedMask = {
      ...LEFT,
      over: [
        [-10, 0],
        [30, 0],
        [30, 20],
        [-10, 20],
      ],
    }
    const box = { left: -10, top: 0, right: 30, bottom: 20 }

    const cleared = appliedMaskClearing(moved, NONE, ONE, box)

    expect(at(cleared, 5)).toBe(0)
    expect(at(cleared, 15)).toBe(0)
    expect(at(cleared, 25)).toBe(255)
    expect(at(cleared, 35)).toBe(255)
  })

  it('is worked out at the scale the painting is drawn at, and over a scaled layer at the scale the canvas was', () => {
    const half = appliedMaskClearing(
      LEFT,
      NONE,
      { x: 0.5, y: 0.5 },
      { left: 0, top: 0, right: 20, bottom: 10 },
    )
    const doubled: AppliedMask = {
      ...LEFT,
      over: [
        [0, 0],
        [80, 0],
        [80, 40],
        [0, 40],
      ],
    }

    expect(at(half, 5, 5, 20)).toBe(0)
    expect(at(half, 15, 5, 20)).toBe(255)
    expect(appliedMaskScale(LEFT, ONE)).toEqual(ONE)
    expect(appliedMaskScale(doubled, ONE)).toEqual({ x: 2, y: 2 })
  })
})
