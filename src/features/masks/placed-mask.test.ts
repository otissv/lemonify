import { describe, expect, it } from 'vitest'

import type { Mask } from '@/features/masks/mask'
import { maskCoverage } from '@/features/masks/mask-coverage'
import { placedMaskCoverage } from '@/features/masks/placed-mask'
import { layerFrame } from '@/features/painting/layer-space'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'

const CANVAS = { width: 40, height: 20 }
const BOX = { left: 0, top: 0, right: 40, bottom: 20 }
const ONE = { x: 1, y: 1 }
const NONE = { images: new Map() }
const LEFT: Mask = {
  density: 100,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [20, 20] },
    },
  ],
}

function at(coverage: Uint8Array, x: number, y: number, width = 40): number {
  return coverage[y * width + x] ?? -1
}

describe('a mask placed with its layer (masks decisions 5 and 12)', () => {
  it('lies over the canvas when it has no layer to follow, exactly as the mask alone', () => {
    expect(placedMaskCoverage(LEFT, NONE, CANVAS, ONE, BOX)).toEqual(
      maskCoverage(LEFT, CANVAS, NONE, ONE, BOX),
    )
  })

  it('is the same over a layer that is not moved, scaled or turned', () => {
    const frame = layerFrame(CANVAS, undefined, DEFAULT_LAYER_SETTINGS)

    expect(placedMaskCoverage(LEFT, NONE, CANVAS, ONE, BOX, frame)).toEqual(
      maskCoverage(LEFT, CANVAS, NONE, ONE, BOX),
    )
  })

  it('moves with its layer', () => {
    const frame = layerFrame(CANVAS, undefined, {
      ...DEFAULT_LAYER_SETTINGS,
      x: 10,
    })
    const coverage = placedMaskCoverage(LEFT, NONE, CANVAS, ONE, BOX, frame)

    expect(at(coverage, 5, 10)).toBe(0)
    expect(at(coverage, 15, 10)).toBe(255)
    expect(at(coverage, 25, 10)).toBe(255)
    expect(at(coverage, 35, 10)).toBe(0)
  })

  it('scales with its layer, about its middle', () => {
    const frame = layerFrame(CANVAS, undefined, {
      ...DEFAULT_LAYER_SETTINGS,
      scale: 50,
    })
    const coverage = placedMaskCoverage(LEFT, NONE, CANVAS, ONE, BOX, frame)

    expect(at(coverage, 12, 10)).toBe(255)
    expect(at(coverage, 18, 10)).toBe(255)
    expect(at(coverage, 22, 10)).toBe(0)
    expect(at(coverage, 5, 10)).toBe(0)
  })

  it('turns with its layer', () => {
    const square = { width: 20, height: 20 }
    const top: Mask = {
      density: 100,
      steps: [
        {
          op: 'shape',
          mode: 'add',
          strength: 100,
          shape: { kind: 'rectangle', from: [0, 0], to: [20, 10] },
        },
      ],
    }
    const frame = layerFrame(square, undefined, {
      ...DEFAULT_LAYER_SETTINGS,
      rotation: 90,
    })
    const coverage = placedMaskCoverage(
      top,
      NONE,
      square,
      ONE,
      { left: 0, top: 0, right: 20, bottom: 20 },
      frame,
    )

    expect(at(coverage, 15, 10, 20)).toBe(255)
    expect(at(coverage, 4, 10, 20)).toBe(0)
  })

  it('works out at the scale the picture is drawn at', () => {
    const frame = layerFrame(CANVAS, undefined, {
      ...DEFAULT_LAYER_SETTINGS,
      x: 10,
    })
    const half = placedMaskCoverage(
      LEFT,
      NONE,
      CANVAS,
      { x: 0.5, y: 0.5 },
      { left: 0, top: 0, right: 20, bottom: 10 },
      frame,
    )

    expect(at(half, 2, 5, 20)).toBe(0)
    expect(at(half, 8, 5, 20)).toBe(255)
    expect(at(half, 18, 5, 20)).toBe(0)
  })
})
