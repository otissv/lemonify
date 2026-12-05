// @vitest-environment node
import { describe, expect, it } from 'vitest'

import type { CloneStroke, HealStroke } from '@/features/painting/stroke'

import { clone } from './clone.ts'
import { heal } from './heal.ts'
import type { PaintRaster } from './paint-raster.ts'

type Colour = readonly [number, number, number, number]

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

/** Light grey on the right; on the left a dark checker of 2 px squares, the texture a heal copies. */
const SOURCE_EDGE = 40
const LIGHT = 180
const DARK = 60
const TEXTURE = 20

function textured(): PaintRaster {
  return filled(100, 50, (x, y) => {
    if (x >= SOURCE_EDGE) return [LIGHT, LIGHT, LIGHT, 255]
    const value =
      DARK +
      ((Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0 ? TEXTURE : -TEXTURE)
    return [value, value, value, 255]
  })
}

function stroke(overrides: Partial<HealStroke> = {}): HealStroke {
  return {
    id: '00000000-0000-4000-8000-000000000003',
    tool: 'heal',
    brush: { size: 16, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    offset: [-50, 0],
    sampling: 'before',
    points: [
      [65, 25, 1],
      [75, 25, 1],
    ],
    clip: WIDE,
    ...overrides,
  }
}

/** The mean and spread of the grey inside the box around (70, 25). */
function inner(raster: PaintRaster): { mean: number; spread: number } {
  const values: number[] = []
  for (let y = 22; y < 28; y += 1) {
    for (let x = 64; x < 76; x += 1) values.push(pixel(raster, x, y)[0] ?? 0)
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length
  return { mean, spread: Math.sqrt(variance) }
}

/** The largest step in grey from a pixel to the next across the stroke's top and bottom edges. */
function seam(raster: PaintRaster): number {
  let largest = 0
  for (let x = 60; x < 81; x += 1) {
    for (let y = 12; y < 38; y += 1) {
      const step = Math.abs(
        (pixel(raster, x, y + 1)[0] ?? 0) - (pixel(raster, x, y)[0] ?? 0),
      )
      const textureStep = y >= 22 && y < 28 && x >= 64 && x < 76
      if (!textureStep) largest = Math.max(largest, step)
    }
  }
  return largest
}

describe('heal', () => {
  it.each(['before', 'live'] as const)(
    'solves a heal larger than the solve can take on a coarser grid, still with no seam, sampling %s',
    async (sampling) => {
      const big = filled(1000, 300, (x, y) => {
        if (x >= 450) return [LIGHT, LIGHT, LIGHT, 255]
        const value =
          DARK +
          ((Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0
            ? TEXTURE
            : -TEXTURE)
        return [value, value, value, 255]
      })
      const wide = stroke({
        sampling,
        brush: {
          size: 200,
          hardness: 100,
          opacity: 100,
          flow: 100,
          spacing: 10,
        },
        offset: [-420, 0],
        points: [
          [600, 150, 1],
          [760, 150, 1],
        ],
      })

      await heal(big, wide, ONE)

      const values: number[] = []
      for (let y = 120; y < 180; y += 1) {
        for (let x = 630; x < 730; x += 1) values.push(pixel(big, x, y)[0] ?? 0)
      }
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length
      expect(Math.abs(mean - LIGHT)).toBeLessThan(12)
      let largest = 0
      for (let x = 560; x < 800; x += 1) {
        for (const y of [48, 49, 50, 51, 250, 251, 252]) {
          largest = Math.max(
            largest,
            Math.abs(
              (pixel(big, x, y + 1)[0] ?? 0) - (pixel(big, x, y)[0] ?? 0),
            ),
          )
        }
      }
      expect(largest).toBeLessThan(TEXTURE * 2 + 6)
    },
  )

  it.each(['before', 'live'] as const)(
    'copies the texture of its source and blends it into what is around it with no seam, sampling %s (decision 32)',
    async (sampling) => {
      const cloned = textured()
      const healed = textured()
      const copy: CloneStroke = { ...stroke({ sampling }), tool: 'clone' }

      await clone(cloned, copy, ONE)
      await heal(healed, stroke({ sampling }), ONE)

      expect(Math.abs(inner(cloned).mean - DARK)).toBeLessThan(8)
      expect(Math.abs(inner(healed).mean - LIGHT)).toBeLessThan(12)
      expect(inner(healed).spread).toBeGreaterThan(TEXTURE / 2)
      expect(seam(cloned)).toBeGreaterThan(80)
      expect(seam(healed)).toBeLessThan(TEXTURE * 2 + 6)
    },
  )

  it('copies from the layer as it was, not from pixels the same heal has already changed, sampling before', async () => {
    const raster = filled(80, 40, (x) =>
      x < 30 ? [255, 0, 0, 255] : [0, 0, 255, 255],
    )
    const reference = filled(80, 40, (x) =>
      x < 30 ? [255, 0, 0, 255] : [0, 0, 255, 255],
    )
    const near = stroke({
      offset: [-6, 0],
      brush: { size: 10, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
      points: [
        [34, 20, 1],
        [60, 20, 1],
      ],
    })
    const copy: CloneStroke = { ...near, tool: 'clone' }

    await heal(raster, near, ONE)
    await clone(reference, copy, ONE)

    expect(pixel(raster, 50, 20)[2]).toBeGreaterThan(200)
    expect(pixel(reference, 50, 20)[2]).toBeGreaterThan(200)
  })

  it('changes no pixel the brush does not cover', async () => {
    const raster = textured()
    const untouched = textured()

    await heal(raster, stroke(), ONE)

    for (const [x, y] of [
      [70, 10],
      [55, 25],
      [85, 25],
      [20, 25],
    ] as const) {
      expect(pixel(raster, x, y)).toEqual(pixel(untouched, x, y))
    }
  })

  it('changes nothing outside its clip', async () => {
    const raster = textured()
    const clip: HealStroke['clip'] = [
      [0, 0],
      [70, 0],
      [70, 50],
      [0, 50],
    ]

    await heal(raster, stroke({ clip }), ONE)

    expect(pixel(raster, 73, 25)).toEqual([LIGHT, LIGHT, LIGHT, 255])
  })

  it('leaves the layer unchanged when the source is the same as what it covers', async () => {
    const raster = filled(60, 40, () => BLUE)

    await heal(
      raster,
      stroke({
        offset: [-20, 0],
        points: [
          [35, 20, 1],
          [45, 20, 1],
        ],
      }),
      ONE,
    )

    expect(pixel(raster, 40, 20)).toEqual([...BLUE])
    expect(pixel(raster, 30, 20)).toEqual([...BLUE])
  })
})
