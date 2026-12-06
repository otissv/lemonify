import { describe, expect, it } from 'vitest'

import {
  boxShape,
  gradientOf,
  gradientPart,
  polygonShape,
  shapePart,
} from '@/features/masks/mask-part-geometry'
import { canvasFrame, layerFrame } from '@/features/painting/layer-space'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'

const CANVAS = { width: 100, height: 80 }
const OVER_CANVAS = canvasFrame(CANVAS)
const BOX = { left: 10, top: 20, width: 40, height: 30 }
const HALF = { mode: 'subtract', strength: 50 } as const

describe('what a shape or gradient drawn on a mask adds to its list (masks decision 18)', () => {
  it('makes a box on a mask over the canvas a rectangle or the ellipse in it', () => {
    expect(boxShape('rectangle', BOX, OVER_CANVAS)).toEqual({
      kind: 'rectangle',
      from: [10, 20],
      to: [50, 50],
    })
    expect(boxShape('ellipse', BOX, OVER_CANVAS)).toEqual({
      kind: 'ellipse',
      centre: [30, 35],
      radii: [20, 15],
    })
  })

  it("keeps a box on a turned layer's mask as the outline it makes there", () => {
    const turned = layerFrame(CANVAS, CANVAS, {
      ...DEFAULT_LAYER_SETTINGS,
      rotation: 30,
    })

    expect(boxShape('rectangle', BOX, turned)).toMatchObject({ kind: 'lasso' })
  })

  it("places shapes and gradients in a scaled layer's own coordinates", () => {
    const doubled = layerFrame(CANVAS, CANVAS, {
      ...DEFAULT_LAYER_SETTINGS,
      scale: 200,
    })
    const shape = boxShape(
      'rectangle',
      { left: 50, top: 40, width: 20, height: 20 },
      doubled,
    )

    expect(shape).toEqual({ kind: 'rectangle', from: [50, 40], to: [60, 50] })
    expect(
      gradientOf('linear', { x: 50, y: 40 }, { x: 70, y: 40 }, doubled),
    ).toEqual({
      type: 'linear',
      from: [50, 40],
      to: [60, 40],
    })
  })

  it('closes a polygon as a lasso, and joins each part as the settings say', () => {
    const polygon = polygonShape(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 5, y: 8 },
      ],
      OVER_CANVAS,
    )

    expect(shapePart(polygon, HALF)).toEqual({
      op: 'shape',
      mode: 'subtract',
      strength: 50,
      shape: {
        kind: 'lasso',
        points: [
          [0, 0],
          [10, 0],
          [5, 8],
        ],
      },
    })
    expect(
      gradientPart({ type: 'radial', from: [0, 0], to: [5, 5] }, HALF),
    ).toEqual({
      op: 'gradient',
      mode: 'subtract',
      strength: 50,
      gradient: { type: 'radial', from: [0, 0], to: [5, 5] },
    })
  })
})
