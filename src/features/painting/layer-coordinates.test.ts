import { describe, expect, it } from 'vitest'

import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { LayerSettings } from '@/features/pipeline/layer'
import { layerSize } from '@/features/pipeline/layer-geometry'

import {
  canvasToLayer,
  findLayerImage,
  layerCoordinates,
  layerFrame,
  layerToCanvas,
} from './layer-space'
import type { Vector } from './layer-space'

const CANVAS = { width: 20, height: 20 }
const IMAGE = { width: 10, height: 10 }

function settings(overrides: Partial<LayerSettings> = {}): LayerSettings {
  return { ...DEFAULT_LAYER_SETTINGS, ...overrides }
}

function nearAll(actual: Vector[], expected: Vector[]): void {
  expect(actual).toHaveLength(expected.length)
  for (const [index, point] of expected.entries()) {
    expect(actual[index]?.x).toBeCloseTo(point.x, 6)
    expect(actual[index]?.y).toBeCloseTo(point.y, 6)
  }
}

describe('the coordinates of a layer (agent painting decision 1)', () => {
  it('gives the canvas size and the placement settings that place the layer', () => {
    const placed = settings({ x: 3, y: -4, scale: 150, rotation: 30 })

    const coordinates = layerCoordinates(CANVAS, IMAGE, placed)

    expect(coordinates.canvas).toEqual(CANVAS)
    expect(coordinates.placement).toEqual({
      anchor: 'centre',
      fit: 'inside',
      x: 3,
      y: -4,
      scale: 150,
      rotation: 30,
    })
  })

  it('at scale 100, unturned and not moved, has the image where it is placed and the canvas corners on the canvas', () => {
    const coordinates = layerCoordinates(CANVAS, IMAGE, settings())

    nearAll(coordinates.layerCorners, [
      { x: 5, y: 5 },
      { x: 15, y: 5 },
      { x: 15, y: 15 },
      { x: 5, y: 15 },
    ])
    nearAll(coordinates.canvasCorners, [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ])
  })

  it('scaled, has its corners spread about its middle on the canvas and the canvas drawn in', () => {
    const coordinates = layerCoordinates(
      CANVAS,
      IMAGE,
      settings({ scale: 200 }),
    )

    nearAll(coordinates.layerCorners, [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ])
    nearAll(coordinates.canvasCorners, [
      { x: 5, y: 5 },
      { x: 15, y: 5 },
      { x: 15, y: 15 },
      { x: 5, y: 15 },
    ])
  })

  it('turned, has its corners turned about its middle, clockwise from its own top left', () => {
    const coordinates = layerCoordinates(
      { width: 40, height: 20 },
      { width: 40, height: 20 },
      settings({ rotation: 90 }),
    )

    nearAll(coordinates.layerCorners, [
      { x: 30, y: -10 },
      { x: 30, y: 30 },
      { x: 10, y: 30 },
      { x: 10, y: -10 },
    ])
  })

  it('moved, has its corners moved by the offset and the canvas corners moved back', () => {
    const coordinates = layerCoordinates(
      CANVAS,
      IMAGE,
      settings({ x: 8, y: -2 }),
    )

    nearAll(coordinates.layerCorners, [
      { x: 13, y: 3 },
      { x: 23, y: 3 },
      { x: 23, y: 13 },
      { x: 13, y: 13 },
    ])
    nearAll(coordinates.canvasCorners, [
      { x: -8, y: 2 },
      { x: 12, y: 2 },
      { x: 12, y: 22 },
      { x: -8, y: 22 },
    ])
  })

  it('agrees with the conversion a stroke is placed by, however the layer is placed', () => {
    const canvas = { width: 640, height: 480 }
    const image = { width: 300, height: 120 }
    const placed = settings({
      scale: 137,
      rotation: 33,
      x: -41,
      y: 17,
      anchor: 'northwest',
    })
    const frame = layerFrame(canvas, image, placed)

    const { layerCorners, canvasCorners } = layerCoordinates(
      canvas,
      image,
      placed,
    )

    const canvasCornersOnCanvas: Vector[] = [
      { x: 0, y: 0 },
      { x: canvas.width, y: 0 },
      { x: canvas.width, y: canvas.height },
      { x: 0, y: canvas.height },
    ]
    nearAll(
      canvasCorners,
      canvasCornersOnCanvas.map((corner) => canvasToLayer(corner, frame)),
    )
    const own = layerCorners.map((corner) => canvasToLayer(corner, frame))
    nearAll(
      own.map((corner) => layerToCanvas(corner, frame)),
      layerCorners,
    )
    const natural = layerSize(canvas, image, placed.fit, 100)
    expect(
      Math.hypot(
        (own[1]?.x ?? 0) - (own[0]?.x ?? 0),
        (own[1]?.y ?? 0) - (own[0]?.y ?? 0),
      ),
    ).toBeCloseTo(natural.width, 6)
    expect(
      Math.hypot(
        (own[3]?.x ?? 0) - (own[0]?.x ?? 0),
        (own[3]?.y ?? 0) - (own[0]?.y ?? 0),
      ),
    ).toBeCloseTo(natural.height, 6)
  })

  it('treats an empty layer as a blank surface the size of the canvas', () => {
    const coordinates = layerCoordinates(
      CANVAS,
      undefined,
      settings({ scale: 200 }),
    )

    nearAll(coordinates.layerCorners, [
      { x: -10, y: -10 },
      { x: 30, y: -10 },
      { x: 30, y: 30 },
      { x: -10, y: 30 },
    ])
  })
})

describe('finding the image a layer is drawn from', () => {
  const sources = [{ id: 'a', width: 10, height: 4 }]

  it('gives the size of the source the layer shows', () => {
    expect(findLayerImage(sources, 'a')).toEqual({
      found: true,
      image: { width: 10, height: 4 },
    })
  })

  it('gives no image for an empty layer', () => {
    expect(findLayerImage(sources, undefined)).toEqual({
      found: true,
      image: undefined,
    })
  })

  it('says when the source the layer shows is gone', () => {
    expect(findLayerImage(sources, 'b')).toEqual({ found: false })
  })
})
