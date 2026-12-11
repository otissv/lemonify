import { beforeEach, describe, expect, it } from 'vitest'

import { MAX_AREA_SHAPES, MAX_STROKE_POINTS } from '@/features/ai/object-area'

import {
  DEFAULT_REMOVAL_BRUSH_SIZE,
  INITIAL_OBJECT_REMOVAL_STATE,
  areaOf,
  useObjectRemovalStore,
} from './object-removal-store'

function area() {
  return useObjectRemovalStore.getState().areas.doc
}

describe('the area Object removal fills on each document (AI tools decision 18)', () => {
  beforeEach(() => {
    useObjectRemovalStore.setState(INITIAL_OBJECT_REMOVAL_STATE)
  })

  it('starts with nothing painted and a brush of its own size', () => {
    expect(area()).toBeUndefined()
    expect(useObjectRemovalStore.getState().brushSize).toBe(
      DEFAULT_REMOVAL_BRUSH_SIZE,
    )
  })

  it("keeps each stroke with the brush's radius at the time, in the layer's coordinates", () => {
    const { beginStroke, extendStroke, setBrushSize } =
      useObjectRemovalStore.getState()
    setBrushSize(20)
    beginStroke('doc', 'layer', { x: 1, y: 2 })
    extendStroke('doc', { x: 3, y: 4 })
    setBrushSize(6)
    beginStroke('doc', 'layer', { x: 9, y: 9 })
    expect(area()).toEqual({
      layerId: 'layer',
      strokes: [
        {
          radius: 10,
          points: [
            { x: 1, y: 2 },
            { x: 3, y: 4 },
          ],
        },
        { radius: 3, points: [{ x: 9, y: 9 }] },
      ],
    })
  })

  it('skips a point where the stroke already is', () => {
    const { beginStroke, extendStroke } = useObjectRemovalStore.getState()
    beginStroke('doc', 'layer', { x: 1, y: 2 })
    extendStroke('doc', { x: 1, y: 2 })
    expect(area()?.strokes[0]?.points).toEqual([{ x: 1, y: 2 }])
  })

  it('starts again when painting on another layer', () => {
    const { beginStroke } = useObjectRemovalStore.getState()
    beginStroke('doc', 'layer', { x: 1, y: 2 })
    beginStroke('doc', 'other', { x: 5, y: 5 })
    expect(area()).toEqual({
      layerId: 'other',
      strokes: [
        { radius: DEFAULT_REMOVAL_BRUSH_SIZE / 2, points: [{ x: 5, y: 5 }] },
      ],
    })
  })

  it('takes back the last stroke, and clears them all', () => {
    const { beginStroke, undo, clear } = useObjectRemovalStore.getState()
    beginStroke('doc', 'layer', { x: 1, y: 2 })
    beginStroke('doc', 'layer', { x: 3, y: 4 })
    undo('doc')
    expect(area()?.strokes).toHaveLength(1)
    clear('doc')
    expect(area()).toBeUndefined()
  })

  it('keeps each document apart', () => {
    const { beginStroke } = useObjectRemovalStore.getState()
    beginStroke('doc', 'layer', { x: 1, y: 2 })
    expect(useObjectRemovalStore.getState().areas.other).toBeUndefined()
  })

  it('stops at the most strokes and points the core takes', () => {
    const { beginStroke, extendStroke } = useObjectRemovalStore.getState()
    for (let index = 0; index < MAX_AREA_SHAPES + 3; index += 1)
      beginStroke('doc', 'layer', { x: index, y: 0 })
    expect(area()?.strokes).toHaveLength(MAX_AREA_SHAPES)
    useObjectRemovalStore.setState(INITIAL_OBJECT_REMOVAL_STATE)
    beginStroke('doc', 'layer', { x: 0, y: 0 })
    for (let index = 1; index < MAX_STROKE_POINTS + 3; index += 1)
      extendStroke('doc', { x: index, y: 0 })
    expect(area()?.strokes[0]?.points).toHaveLength(MAX_STROKE_POINTS)
  })

  it('gives the area of a layer as the core takes it, or undefined when nothing is painted on it', () => {
    const { beginStroke } = useObjectRemovalStore.getState()
    expect(areaOf(area(), 'layer')).toBeUndefined()
    beginStroke('doc', 'layer', { x: 1, y: 2 })
    expect(areaOf(area(), 'other')).toBeUndefined()
    expect(areaOf(area(), 'layer')).toEqual({
      strokes: [
        { radius: DEFAULT_REMOVAL_BRUSH_SIZE / 2, points: [{ x: 1, y: 2 }] },
      ],
      rectangles: [],
    })
  })
})
