import { describe, expect, it } from 'vitest'

import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { LayerSettings } from '@/features/pipeline/layer'

import {
  canvasClip,
  canvasToLayer,
  layerFrame,
  layerToCanvas,
} from './layer-space'

const CANVAS = { width: 20, height: 20 }
const IMAGE = { width: 10, height: 10 }

function settings(overrides: Partial<LayerSettings> = {}): LayerSettings {
  return { ...DEFAULT_LAYER_SETTINGS, ...overrides }
}

function near(
  actual: { x: number; y: number },
  expected: { x: number; y: number },
): void {
  expect(actual.x).toBeCloseTo(expected.x, 6)
  expect(actual.y).toBeCloseTo(expected.y, 6)
}

describe('layer space', () => {
  it('is the canvas while the layer is unmoved, unscaled and unturned', () => {
    const frame = layerFrame(CANVAS, IMAGE, settings())

    near(canvasToLayer({ x: 3, y: 17 }, frame), { x: 3, y: 17 })
    near(layerToCanvas({ x: 3, y: 17 }, frame), { x: 3, y: 17 })
  })

  it('follows the layer when it is scaled, so a point keeps its place on the image', () => {
    const frame = layerFrame(CANVAS, IMAGE, settings({ scale: 200 }))

    near(canvasToLayer({ x: 14, y: 4 }, frame), { x: 12, y: 7 })
  })

  it("follows the layer when it is turned about its image's middle", () => {
    const frame = layerFrame(CANVAS, IMAGE, settings({ rotation: 90 }))

    near(canvasToLayer({ x: 10, y: 12 }, frame), { x: 12, y: 10 })
  })

  it('follows the layer when it is moved', () => {
    const frame = layerFrame(CANVAS, IMAGE, settings({ x: 8, y: -2 }))

    near(canvasToLayer({ x: 18, y: 8 }, frame), { x: 10, y: 10 })
  })

  it('goes there and back to the same point however the layer is placed', () => {
    const frame = layerFrame(
      { width: 640, height: 480 },
      { width: 300, height: 120 },
      settings({
        scale: 137,
        rotation: 33,
        x: -41,
        y: 19,
        anchor: 'southwest',
        fit: 'contain',
      }),
    )
    const point = { x: 123.5, y: 456.25 }

    near(layerToCanvas(canvasToLayer(point, frame), frame), point)
  })

  it('treats an empty layer as a surface the size of the canvas', () => {
    const frame = layerFrame(CANVAS, undefined, settings({ scale: 50 }))

    near(canvasToLayer({ x: 10, y: 10 }, frame), { x: 10, y: 10 })
    near(canvasToLayer({ x: 12, y: 10 }, frame), { x: 14, y: 10 })
  })

  it("gives the canvas's corners in the layer's coordinates, the clip a new stroke is cut to", () => {
    expect(canvasClip(CANVAS, layerFrame(CANVAS, IMAGE, settings()))).toEqual([
      [0, 0],
      [20, 0],
      [20, 20],
      [0, 20],
    ])
    const moved = canvasClip(
      CANVAS,
      layerFrame(CANVAS, IMAGE, settings({ x: 5 })),
    )
    expect(moved[0]?.[0]).toBeCloseTo(-5, 6)
    expect(moved[1]?.[0]).toBeCloseTo(15, 6)
  })
})
