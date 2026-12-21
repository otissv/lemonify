import { describe, expect, it } from 'vitest'

import {
  NOTHING_TO_REMOVE,
  ObjectAreaSchema,
  areaShapesBox,
  rasterArea,
} from './object-area'

describe('the area to remove, as painted or given as rectangles', () => {
  it('takes strokes and rectangles in the layer coordinates, which may be negative', () => {
    const area = ObjectAreaSchema.parse({
      strokes: [{ radius: 2, points: [{ x: -1, y: 3 }] }],
      rectangles: [{ left: -4, top: 0, width: 2, height: 1 }],
    })
    expect(area.strokes).toHaveLength(1)
    expect(area.rectangles).toHaveLength(1)
  })

  it('starts with no strokes and no rectangles', () => {
    expect(ObjectAreaSchema.parse({})).toEqual({ strokes: [], rectangles: [] })
  })

  it('refuses a stroke with no points, a brush of no size and an empty rectangle', () => {
    expect(
      ObjectAreaSchema.safeParse({ strokes: [{ radius: 2, points: [] }] })
        .success,
    ).toBe(false)
    expect(
      ObjectAreaSchema.safeParse({
        strokes: [{ radius: 0, points: [{ x: 0, y: 0 }] }],
      }).success,
    ).toBe(false)
    expect(
      ObjectAreaSchema.safeParse({
        rectangles: [{ left: 0, top: 0, width: 0, height: 4 }],
      }).success,
    ).toBe(false)
  })

  it('says what to do when nothing is painted', () => {
    expect(NOTHING_TO_REMOVE).toBe('Paint over what to remove.')
  })
})

describe('the box around the area', () => {
  it('is undefined when nothing is painted', () => {
    expect(areaShapesBox({ strokes: [], rectangles: [] })).toBeUndefined()
  })

  it('takes in each stroke with its brush and each rectangle, in whole pixels', () => {
    expect(
      areaShapesBox({
        strokes: [
          {
            radius: 1.5,
            points: [
              { x: 2, y: 2 },
              { x: 6, y: 3 },
            ],
          },
        ],
        rectangles: [{ left: 8.5, top: 0.5, width: 1, height: 1 }],
      }),
    ).toEqual({ left: 0, top: 0, width: 10, height: 5 })
  })
})

describe('the area as greys', () => {
  const box = { left: 0, top: 0, width: 8, height: 4 }

  it('is full inside a rectangle and empty outside it', () => {
    const greys = rasterArea(
      { strokes: [], rectangles: [{ left: 2, top: 1, width: 3, height: 2 }] },
      box,
    )
    const rows = [...Array(4).keys()].map((y) =>
      [...greys.subarray(y * 8, y * 8 + 8)]
        .map((v) => (v > 0 ? 1 : 0))
        .join(''),
    )
    expect(rows).toEqual(['00000000', '00111000', '00111000', '00000000'])
  })

  it('covers a line the width of the brush along a stroke', () => {
    const greys = rasterArea(
      {
        strokes: [
          {
            radius: 1,
            points: [
              { x: 1.5, y: 2 },
              { x: 6.5, y: 2 },
            ],
          },
        ],
        rectangles: [],
      },
      box,
    )
    expect(greys[1 * 8 + 4]).toBe(255)
    expect(greys[2 * 8 + 1]).toBe(255)
    expect(greys[0 * 8 + 4]).toBeLessThan(255)
    expect(greys[3 * 8 + 0]).toBe(0)
  })

  it('stamps a single point as a disc', () => {
    const greys = rasterArea(
      { strokes: [{ radius: 1, points: [{ x: 4, y: 2 }] }], rectangles: [] },
      box,
    )
    expect(greys[1 * 8 + 3]).toBeGreaterThan(128)
    expect(greys[0 * 8 + 0]).toBe(0)
  })

  it('lies where the box says in the layer coordinates', () => {
    const greys = rasterArea(
      { strokes: [], rectangles: [{ left: 10, top: 20, width: 1, height: 1 }] },
      { left: 10, top: 20, width: 2, height: 1 },
    )
    expect([...greys]).toEqual([255, 0])
  })
})
