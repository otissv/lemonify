import { describe, expect, it } from 'vitest'

import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'

import { layerFrame } from './layer-space'
import { dragShape, lassoShape, modeOf } from './selection-shapes'
import { MAX_FILL_CORNERS } from './stroke-limits'

const CANVAS = { width: 100, height: 80 }
const IMAGE = { width: 50, height: 40 }
const MOVED = layerFrame(CANVAS, IMAGE, { ...DEFAULT_LAYER_SETTINGS, x: 10 })
const TURNED = layerFrame(CANVAS, IMAGE, {
  ...DEFAULT_LAYER_SETTINGS,
  rotation: 30,
})

describe('the shapes the selection tools make (painting decision 38)', () => {
  it("makes a rectangle or an ellipse in the layer's own coordinates from a drag on the canvas", () => {
    const rectangle = dragShape(
      'rectangle',
      { x: 40, y: 30 },
      { x: 20, y: 10 },
      MOVED,
    )
    const ellipse = dragShape(
      'ellipse',
      { x: 20, y: 10 },
      { x: 40, y: 30 },
      MOVED,
    )

    expect(rectangle).toMatchObject({ kind: 'rectangle' })
    expect(ellipse).toMatchObject({ kind: 'ellipse', radii: [10, 10] })
    if (rectangle?.kind !== 'rectangle') return
    expect(rectangle.to[0] - rectangle.from[0]).toBeCloseTo(20)
  })

  it('makes the shape seen on the canvas as a lasso on a turned layer', () => {
    const turned = dragShape(
      'rectangle',
      { x: 20, y: 10 },
      { x: 40, y: 30 },
      TURNED,
    )
    expect(turned).toMatchObject({ kind: 'lasso' })
    if (turned?.kind !== 'lasso') return
    expect(turned.points).toHaveLength(4)
  })

  it('makes no shape from a click, which has no size', () => {
    expect(
      dragShape('rectangle', { x: 20, y: 10 }, { x: 20.2, y: 30 }, MOVED),
    ).toBeUndefined()
  })

  it('makes a lasso of at most as many points as a selection keeps, and none of fewer than three', () => {
    const many = Array.from({ length: MAX_FILL_CORNERS * 3 }, (_, index) => ({
      x: 50 + 30 * Math.cos(index / 100),
      y: 40 + 30 * Math.sin(index / 100),
    }))
    const shape = lassoShape(many, MOVED)
    expect(shape?.kind).toBe('lasso')
    if (shape?.kind !== 'lasso') return
    expect(shape.points.length).toBeLessThanOrEqual(MAX_FILL_CORNERS)
    expect(
      lassoShape(
        [
          { x: 1, y: 1 },
          { x: 2, y: 2 },
        ],
        MOVED,
      ),
    ).toBeUndefined()
  })

  it('joins by the modifiers held, or else by the mode picked', () => {
    const none = { shiftKey: false, altKey: false }
    expect(modeOf(none, 'intersect')).toBe('intersect')
    expect(modeOf({ shiftKey: true, altKey: false }, 'new')).toBe('add')
    expect(modeOf({ shiftKey: false, altKey: true }, 'new')).toBe('subtract')
    expect(modeOf({ shiftKey: true, altKey: true }, 'new')).toBe('intersect')
  })
})
