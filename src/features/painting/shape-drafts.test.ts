import { describe, expect, it } from 'vitest'

import { DEFAULT_SHAPE_SETTINGS } from './brush-settings'
import {
  draftShape,
  draftTakesMore,
  isDraggedShape,
  shapeStrokeOf,
} from './shape-drafts'

describe('shapes as the Shape tool draws them (agent painting decision 3)', () => {
  it('drags a line, a rectangle and an ellipse, and clicks a polyline and a curve', () => {
    expect(isDraggedShape('line')).toBe(true)
    expect(isDraggedShape('rectangle')).toBe(true)
    expect(isDraggedShape('ellipse')).toBe(true)
    expect(isDraggedShape('polyline')).toBe(false)
    expect(isDraggedShape('curve')).toBe(false)
  })

  it('makes a line and a rectangle from where the drag starts and ends', () => {
    expect(
      draftShape(
        'line',
        [
          [1, 2],
          [5, 6],
        ],
        false,
      ),
    ).toEqual({ kind: 'line', from: [1, 2], to: [5, 6] })
    expect(
      draftShape(
        'rectangle',
        [
          [1, 2],
          [5, 6],
        ],
        false,
      ),
    ).toEqual({
      kind: 'rectangle',
      from: [1, 2],
      to: [5, 6],
    })
  })

  it('makes an ellipse filling the box the drag spans', () => {
    expect(
      draftShape(
        'ellipse',
        [
          [10, 20],
          [30, 60],
        ],
        false,
      ),
    ).toEqual({
      kind: 'ellipse',
      centre: [20, 40],
      radii: [10, 20],
    })
  })

  it('makes nothing from a drag that spans no area or length', () => {
    expect(
      draftShape(
        'ellipse',
        [
          [10, 20],
          [10, 60],
        ],
        false,
      ),
    ).toBeUndefined()
    expect(
      draftShape(
        'rectangle',
        [
          [10, 20],
          [30, 20],
        ],
        false,
      ),
    ).toBeUndefined()
    expect(
      draftShape(
        'line',
        [
          [10, 20],
          [10, 20],
        ],
        false,
      ),
    ).toBeUndefined()
  })

  it('makes a polyline through the points clicked, closed when the setting says', () => {
    const points: Array<[number, number]> = [
      [0, 0],
      [10, 0],
      [10, 10],
    ]

    expect(draftShape('polyline', points, true)).toEqual({
      kind: 'polyline',
      points,
      closed: true,
    })
    expect(draftShape('polyline', points.slice(0, 1), false)).toBeUndefined()
    expect(draftShape('polyline', points.slice(0, 2), true)).toBeUndefined()
  })

  it('makes a curve from four clicks: its start, its two control points and its end', () => {
    expect(draftTakesMore('curve', 3)).toBe(true)
    expect(draftTakesMore('curve', 4)).toBe(false)
    expect(
      draftShape(
        'curve',
        [
          [0, 0],
          [0, 10],
          [10, 10],
          [10, 0],
        ],
        false,
      ),
    ).toEqual({
      kind: 'curve',
      from: [0, 0],
      control1: [0, 10],
      control2: [10, 10],
      to: [10, 0],
    })
  })

  it('keeps taking points for a polyline until it is finished', () => {
    expect(draftTakesMore('polyline', 50)).toBe(true)
  })

  it("draws a shape's outline with the tool's own brush and colour", () => {
    const settings = {
      ...DEFAULT_SHAPE_SETTINGS,
      colour: '#ff0000',
      size: 7,
      fill: false,
    }
    const shape = { kind: 'line', from: [0, 0], to: [5, 5] } as const

    expect(
      shapeStrokeOf(settings, { kind: 'line', from: [0, 0], to: [5, 5] }),
    ).toEqual({
      tool: 'paint',
      colour: '#ff0000',
      brush: {
        size: 7,
        hardness: settings.hardness,
        opacity: settings.opacity,
        flow: settings.flow,
        spacing: settings.spacing,
      },
      shape: { ...shape, from: [0, 0], to: [5, 5] },
    })
  })

  it('fills a closed shape with its colour and opacity when Fill is on, and draws the outline of an open one', () => {
    const settings = {
      ...DEFAULT_SHAPE_SETTINGS,
      colour: '#00ff00',
      opacity: 40,
      fill: true,
    }
    const rectangle = {
      kind: 'rectangle' as const,
      from: [0, 0] as [number, number],
      to: [5, 5] as [number, number],
    }

    expect(shapeStrokeOf(settings, rectangle)).toEqual({
      tool: 'fill',
      colour: '#00ff00',
      opacity: 40,
      shape: rectangle,
    })
    expect(
      shapeStrokeOf(settings, { kind: 'line', from: [0, 0], to: [5, 5] }).tool,
    ).toBe('paint')
  })
})
