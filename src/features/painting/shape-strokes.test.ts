import { describe, expect, it } from 'vitest'

import { shapeStroke, ShapeStrokeSchema } from './shape-strokes'
import { shapePath } from './shapes'
import type { Shape } from './shapes'
import { StrokeSchema } from './stroke'
import type { Stroke } from './stroke'

const ID = '00000000-0000-4000-8000-000000000001'
const CLIP: Stroke['clip'] = [
  [0, 0],
  [100, 0],
  [100, 80],
  [0, 80],
]
const BRUSH = { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 }

describe('strokes made from shapes (agent painting decision 3)', () => {
  it('makes an outline the stroke a hand would draw along it: its path at full pressure, with the tool and brush given', () => {
    const shape: Shape = { kind: 'ellipse', centre: [50, 40], radii: [20, 10] }

    const stroke = shapeStroke(
      ShapeStrokeSchema.parse({
        tool: 'paint',
        colour: '#ff0000',
        brush: BRUSH,
        shape,
      }),
      CLIP,
      ID,
    )

    expect(stroke).toEqual({
      id: ID,
      tool: 'paint',
      colour: '#ff0000',
      brush: BRUSH,
      clip: CLIP,
      points: shapePath(shape).map(([x, y]) => [x, y, 1]),
    })
    expect(StrokeSchema.safeParse(stroke).success).toBe(true)
  })

  it.each(['eraser', 'smudge', 'clone', 'heal'] as const)(
    'makes an outline with the %s, keeping its own settings',
    (tool) => {
      const given =
        tool === 'smudge'
          ? {
              tool,
              strength: 50,
              brush: { size: 8, hardness: 50, spacing: 10 },
            }
          : tool === 'eraser'
            ? { tool, brush: BRUSH }
            : { tool, brush: BRUSH, offset: [5, 0], sampling: 'before' }
      const stroke = shapeStroke(
        ShapeStrokeSchema.parse({
          ...given,
          shape: { kind: 'line', from: [1, 1], to: [9, 9] },
        }),
        CLIP,
        ID,
      )

      expect(stroke.tool).toBe(tool)
      expect(StrokeSchema.safeParse(stroke).success).toBe(true)
    },
  )

  it('fills a closed shape with one fill stroke, its corners in layer coordinates', () => {
    const stroke = shapeStroke(
      ShapeStrokeSchema.parse({
        tool: 'fill',
        colour: '#00ff00',
        opacity: 80,
        shape: { kind: 'rectangle', from: [10, 10], to: [30, 20] },
      }),
      CLIP,
      ID,
    )

    expect(stroke).toEqual({
      id: ID,
      tool: 'fill',
      colour: '#00ff00',
      opacity: 80,
      clip: CLIP,
      outline: [
        [10, 10],
        [30, 10],
        [30, 20],
        [10, 20],
      ],
    })
    expect(StrokeSchema.safeParse(stroke).success).toBe(true)
  })

  it('refuses to fill a shape that is not closed, naming the field', () => {
    const checked = ShapeStrokeSchema.safeParse({
      tool: 'fill',
      colour: '#00ff00',
      opacity: 100,
      shape: { kind: 'line', from: [0, 0], to: [5, 5] },
    })

    expect(checked.success).toBe(false)
    expect(checked.error?.issues[0]?.path).toEqual(['shape'])
    expect(checked.error?.issues[0]?.message).toBe(
      'Only a rectangle, an ellipse or a closed polyline can be filled.',
    )
  })
})
