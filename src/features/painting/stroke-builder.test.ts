import { describe, expect, it } from 'vitest'

import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'

import {
  DEFAULT_BRUSH_SETTINGS,
  DEFAULT_ERASER_SETTINGS,
  DEFAULT_SMUDGE_SETTINGS,
} from './brush-settings'
import { layerFrame } from './layer-space'
import { MAX_STROKE_POINTS, StrokeSchema } from './stroke'
import { finishedStroke, pointerPressure, strokePoint } from './stroke-builder'

const CANVAS = { width: 100, height: 80 }
const FRAME = layerFrame(
  CANVAS,
  { width: 50, height: 40 },
  { ...DEFAULT_LAYER_SETTINGS, x: 10 },
)
const ID = '00000000-0000-4000-8000-000000000001'

describe('making a stroke from the pointer', () => {
  it("uses a pen's pressure only while the brush asks for it, and paints at full size with a mouse", () => {
    expect(
      pointerPressure(
        { pointerType: 'pen', pressure: 0.3 },
        DEFAULT_BRUSH_SETTINGS,
      ),
    ).toBe(0.3)
    expect(
      pointerPressure(
        { pointerType: 'pen', pressure: 0.3 },
        { ...DEFAULT_BRUSH_SETTINGS, pressure: false },
      ),
    ).toBe(1)
    expect(
      pointerPressure(
        { pointerType: 'mouse', pressure: 0.5 },
        DEFAULT_BRUSH_SETTINGS,
      ),
    ).toBe(1)
    expect(
      pointerPressure(
        { pointerType: 'touch', pressure: 0 },
        DEFAULT_BRUSH_SETTINGS,
      ),
    ).toBe(1)
  })

  it("keeps each point in the layer's own coordinates", () => {
    expect(strokePoint({ x: 60, y: 40 }, 0.5, FRAME)).toEqual([50, 40, 0.5])
  })

  it('makes a paint stroke the server accepts, cut to the canvas, from the brush as it is', () => {
    const stroke = finishedStroke({
      id: ID,
      settings: { tool: 'paint', ...DEFAULT_BRUSH_SETTINGS, colour: '#123456' },
      points: [
        [1, 2, 1],
        [3, 4, 1],
      ],
      canvas: CANVAS,
      frame: FRAME,
    })

    expect(StrokeSchema.parse(stroke)).toEqual(stroke)
    expect(stroke).toMatchObject({ tool: 'paint', colour: '#123456', id: ID })
    expect(stroke.clip[0]).toEqual([-10, 0])
  })

  it('makes an eraser stroke without a colour', () => {
    const stroke = finishedStroke({
      id: ID,
      settings: { tool: 'eraser', ...DEFAULT_ERASER_SETTINGS },
      points: [[1, 2, 1]],
      canvas: CANVAS,
      frame: FRAME,
    })

    expect(stroke.tool).toBe('eraser')
    expect(stroke).not.toHaveProperty('colour')
  })

  it('makes a smudge stroke with its strength and only the shape it needs', () => {
    const stroke = finishedStroke({
      id: ID,
      settings: { tool: 'smudge', ...DEFAULT_SMUDGE_SETTINGS, strength: 70 },
      points: [[1, 2, 1]],
      canvas: CANVAS,
      frame: FRAME,
    })

    expect(StrokeSchema.parse(stroke)).toEqual(stroke)
    expect(stroke).toMatchObject({
      tool: 'smudge',
      strength: 70,
      brush: {
        size: DEFAULT_SMUDGE_SETTINGS.size,
        hardness: DEFAULT_SMUDGE_SETTINGS.hardness,
        spacing: DEFAULT_SMUDGE_SETTINGS.spacing,
      },
    })
    expect(stroke).not.toHaveProperty('colour')
    expect(stroke.brush).not.toHaveProperty('opacity')
  })

  it('drops points that add nothing, and never sends more points than a stroke may have', () => {
    const straight = Array.from(
      { length: 50 },
      (_, index): [number, number, number] => [index, 10, 1],
    )
    const wiggle = Array.from(
      { length: MAX_STROKE_POINTS * 2 },
      (_, index): [number, number, number] => [index / 10, (index % 2) * 40, 1],
    )
    const common = {
      id: ID,
      settings: { tool: 'paint' as const, ...DEFAULT_BRUSH_SETTINGS },
      canvas: CANVAS,
      frame: FRAME,
    }

    expect(finishedStroke({ ...common, points: straight }).points).toHaveLength(
      2,
    )
    expect(
      finishedStroke({ ...common, points: wiggle }).points.length,
    ).toBeLessThanOrEqual(MAX_STROKE_POINTS)
  })
})
