// @vitest-environment node
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import type { CloneStroke } from '@/features/painting/stroke'

import { clone } from './clone.ts'
import type { PaintRaster } from './paint-raster.ts'

type Colour = readonly [number, number, number, number]

const RED: Colour = [255, 0, 0, 255]
const BLUE: Colour = [0, 0, 255, 255]
const WIDE: CloneStroke['clip'] = [
  [-1000, -1000],
  [1000, -1000],
  [1000, 1000],
  [-1000, 1000],
]
const ONE = { x: 1, y: 1 }

function filled(
  width: number,
  height: number,
  colourAt: (x: number, y: number) => Colour,
): PaintRaster {
  const data = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set(colourAt(x, y), (y * width + x) * 4)
    }
  }
  return { image: { data, width, height }, left: 0, top: 0 }
}

function pixel(raster: PaintRaster, x: number, y: number): number[] {
  const at = ((y - raster.top) * raster.image.width + (x - raster.left)) * 4
  return [...raster.image.data.subarray(at, at + 4)]
}

function stroke(overrides: Partial<CloneStroke> = {}): CloneStroke {
  return {
    id: '00000000-0000-4000-8000-000000000002',
    tool: 'clone',
    brush: { size: 10, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    offset: [-40, 0],
    sampling: 'before',
    points: [
      [50, 20, 1],
      [60, 20, 1],
    ],
    clip: WIDE,
    ...overrides,
  }
}

const halves = (): PaintRaster => filled(80, 40, (x) => (x < 30 ? RED : BLUE))

describe('clone', () => {
  it('copies the pixels at the saved offset under the brush (decision 30)', async () => {
    const raster = halves()

    await clone(raster, stroke(), ONE)

    expect(pixel(raster, 55, 20)).toEqual([...RED])
    expect(pixel(raster, 55, 35)).toEqual([...BLUE])
    expect(pixel(raster, 75, 20)).toEqual([...BLUE])
  })

  it('copies only part of the source at a lower opacity', async () => {
    const raster = halves()

    await clone(
      raster,
      stroke({
        brush: { size: 10, hardness: 100, opacity: 50, flow: 100, spacing: 10 },
      }),
      ONE,
    )

    const [red = 0, , blue = 0] = pixel(raster, 55, 20)
    expect(red).toBeGreaterThan(100)
    expect(red).toBeLessThan(155)
    expect(blue).toBeGreaterThan(100)
  })

  it('copies the layer as it was before the stroke, or as the stroke paints it (decision 31)', async () => {
    const chained = stroke({
      offset: [-10, 0],
      points: [
        [25, 20, 1],
        [60, 20, 1],
      ],
    })
    const before = halves()
    const live = halves()

    await clone(before, chained, ONE)
    await clone(live, { ...chained, sampling: 'live' }, ONE)

    expect(pixel(before, 55, 20)).toEqual([...BLUE])
    expect(pixel(live, 55, 20)[0]).toBeGreaterThan(200)
  })

  it('copies nothing from off the layer: a source past its edge is transparent', async () => {
    const raster = filled(40, 40, () => BLUE)

    await clone(
      raster,
      stroke({
        offset: [-30, 0],
        points: [
          [10, 20, 1],
          [12, 20, 1],
        ],
      }),
      ONE,
    )

    expect(pixel(raster, 11, 20)[3]).toBe(0)
    expect(pixel(raster, 30, 20)).toEqual([...BLUE])
  })

  it('changes nothing outside its clip', async () => {
    const raster = halves()
    const clip: CloneStroke['clip'] = [
      [0, 0],
      [55, 0],
      [55, 40],
      [0, 40],
    ]

    await clone(raster, stroke({ clip }), ONE)

    expect(pixel(raster, 52, 20)).toEqual([...RED])
    expect(pixel(raster, 58, 20)).toEqual([...BLUE])
  })

  it.each(['before', 'live'] as const)(
    'gives the same result at every scale of the layer, sampling %s',
    async (sampling) => {
      const small = halves()
      const large = filled(160, 80, (x) => (x < 60 ? RED : BLUE))
      const soft = stroke({
        sampling,
        brush: { size: 10, hardness: 40, opacity: 80, flow: 70, spacing: 10 },
      })

      await clone(small, soft, ONE)
      await clone(large, soft, { x: 2, y: 2 })

      const shrunk = await sharp(large.image.data, {
        raw: { width: 160, height: 80, channels: 4 },
      })
        .resize(80, 40, { kernel: 'cubic' })
        .raw()
        .toBuffer()
      let difference = 0
      for (let at = 0; at < shrunk.length; at += 1) {
        difference += Math.abs((shrunk[at] ?? 0) - (small.image.data[at] ?? 0))
      }
      expect(difference / shrunk.length).toBeLessThan(6)
    },
  )

  it('works on a raster that is not at the layer origin', async () => {
    const raster: PaintRaster = { ...halves(), left: -10, top: 5 }

    await clone(
      raster,
      stroke({
        points: [
          [40, 25, 1],
          [50, 25, 1],
        ],
      }),
      ONE,
    )

    expect(pixel(raster, 45, 25)).toEqual([...RED])
  })
})
