import { describe, expect, it } from 'vitest'

import { areaOverlay, areaPaint, areaPixels } from './area-paint'
import type { BucketStroke, FillStroke, GradientStroke } from './stroke'

const WIDE: FillStroke['clip'] = [
  [-1000, -1000],
  [1000, -1000],
  [1000, 1000],
  [-1000, 1000],
]
const ONE = { x: 1, y: 1 }

function gradient(changes: Partial<GradientStroke> = {}): GradientStroke {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    tool: 'gradient',
    type: 'linear',
    from: [0, 0],
    to: [10, 0],
    stops: [
      { colour: '#000000', at: 0 },
      { colour: '#ff8040', at: 100 },
    ],
    opacity: 100,
    clip: WIDE,
    ...changes,
  }
}

function bucket(changes: Partial<BucketStroke> = {}): BucketStroke {
  return {
    id: '00000000-0000-4000-8000-000000000002',
    tool: 'bucket',
    colour: '#336699',
    opacity: 100,
    at: [2, 2],
    tolerance: 0,
    contiguous: true,
    area: {
      top: 1,
      rows: [
        [1, 3],
        [1, 2],
      ],
    },
    clip: WIDE,
    ...changes,
  }
}

function rgbAt(
  colours: Uint8Array,
  width: number,
  x: number,
  y: number,
): number[] {
  const at = (y * width + x) * 3
  return [colours[at] ?? -1, colours[at + 1] ?? -1, colours[at + 2] ?? -1]
}

describe('a gradient, pixel by pixel', () => {
  it('blends from the first stop to the last along a line, at each pixel middle', () => {
    const area = { left: 0, top: 0, right: 10, bottom: 1 }
    const { coverage, colours } = areaPaint(gradient(), ONE, area)

    expect([...coverage]).toEqual(Array(10).fill(255))
    expect(rgbAt(colours, 10, 0, 0)).toEqual([13, 6, 3])
    expect(rgbAt(colours, 10, 9, 0)).toEqual([242, 122, 61])
  })

  it('keeps the end colours past either end', () => {
    const area = { left: -5, top: 0, right: 15, bottom: 1 }
    const { colours } = areaPaint(gradient(), ONE, area)

    expect(rgbAt(colours, 20, 0, 0)).toEqual([0, 0, 0])
    expect(rgbAt(colours, 20, 19, 0)).toEqual([255, 128, 64])
  })

  it('blends between the stops either side of a point', () => {
    const three = gradient({
      stops: [
        { colour: '#000000', at: 0 },
        { colour: '#ffffff', at: 50 },
        { colour: '#ff0000', at: 100 },
      ],
      from: [0, 0],
      to: [100, 0],
    })
    const area = { left: 25, top: 0, right: 26, bottom: 1 }

    expect(rgbAt(areaPaint(three, ONE, area).colours, 1, 0, 0)).toEqual([
      130, 130, 130,
    ])
    const later = { left: 75, top: 0, right: 76, bottom: 1 }
    expect(rgbAt(areaPaint(three, ONE, later).colours, 1, 0, 0)).toEqual([
      255, 125, 125,
    ])
  })

  it('blends outwards from the start in a radial gradient', () => {
    const radial = gradient({ type: 'radial', from: [5, 5], to: [15, 5] })
    const area = { left: 0, top: 0, right: 20, bottom: 20 }
    const { colours } = areaPaint(radial, ONE, area)

    expect(rgbAt(colours, 20, 5, 5)).toEqual(rgbAt(colours, 20, 4, 4))
    expect(rgbAt(colours, 20, 5, 0)).toEqual(rgbAt(colours, 20, 0, 5))
    expect(rgbAt(colours, 20, 19, 19)).toEqual([255, 128, 64])
  })

  it('works out each pixel in layer coordinates when drawn smaller', () => {
    const area = { left: 0, top: 0, right: 5, bottom: 1 }
    const { colours } = areaPaint(gradient(), { x: 0.5, y: 0.5 }, area)

    expect(rgbAt(colours, 5, 0, 0)).toEqual([26, 13, 6])
  })

  it('covers only the part inside its clip', () => {
    const clip: GradientStroke['clip'] = [
      [0, 0],
      [5, 0],
      [5, 1],
      [0, 1],
    ]
    const area = { left: 0, top: 0, right: 10, bottom: 1 }
    const { coverage } = areaPaint(gradient({ clip }), ONE, area)

    expect([...coverage]).toEqual([255, 255, 255, 255, 255, 0, 0, 0, 0, 0])
  })
})

describe('a bucket fill, pixel by pixel', () => {
  it('covers the pixels of its area and nothing else, in its colour', () => {
    const area = { left: 0, top: 0, right: 4, bottom: 4 }
    const { coverage, colours } = areaPaint(bucket(), ONE, area)

    expect([...coverage]).toEqual([
      0, 0, 0, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0, 0, 0, 0,
    ])
    expect(rgbAt(colours, 4, 1, 1)).toEqual([0x33, 0x66, 0x99])
  })

  it('covers a pixel drawn smaller by how much of it the area covers', () => {
    const area = { left: 0, top: 0, right: 2, bottom: 2 }
    const { coverage } = areaPaint(bucket(), { x: 0.5, y: 0.5 }, area)

    expect([...coverage]).toEqual([64, 64, 64, 0])
  })

  it('cuts the area to its clip', () => {
    const clip: BucketStroke['clip'] = [
      [0, 0],
      [2, 0],
      [2, 10],
      [0, 10],
    ]
    const area = { left: 0, top: 0, right: 4, bottom: 4 }
    const { coverage } = areaPaint(bucket({ clip }), ONE, area)

    expect(coverage[1 * 4 + 1]).toBe(255)
    expect(coverage[1 * 4 + 2]).toBe(0)
  })
})

describe('the pixels the engines and the server lay', () => {
  it('gives the engines the colour premultiplied by the coverage, before the opacity', () => {
    const area = { left: 0, top: 0, right: 2, bottom: 2 }
    const pixels = areaPixels(bucket(), { x: 0.5, y: 0.5 }, area)

    expect([...pixels.slice(0, 4)]).toEqual([13, 26, 38, 64])
    expect([...pixels.slice(12, 16)]).toEqual([0, 0, 0, 0])
  })

  it('gives the server the colour as it is, with the coverage faded by the opacity', () => {
    const area = { left: 0, top: 0, right: 4, bottom: 4 }
    const overlay = areaOverlay(bucket({ opacity: 50 }), ONE, area)

    expect([...overlay.slice(20, 24)]).toEqual([0x33, 0x66, 0x99, 128])
    expect([...overlay.slice(0, 4)]).toEqual([0, 0, 0, 0])
  })

  it('lays a fill as it always has', () => {
    const fill: FillStroke = {
      id: '00000000-0000-4000-8000-000000000003',
      tool: 'fill',
      colour: '#336699',
      opacity: 100,
      outline: [
        [0, 0],
        [2, 0],
        [2, 2],
        [0, 2],
      ],
      clip: WIDE,
    }
    const area = { left: 0, top: 0, right: 3, bottom: 1 }

    expect([...areaPixels(fill, ONE, area)]).toEqual([
      0x33, 0x66, 0x99, 255, 0x33, 0x66, 0x99, 255, 0, 0, 0, 0,
    ])
  })
})
