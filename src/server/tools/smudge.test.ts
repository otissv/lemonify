// @vitest-environment node
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import type { SmudgeStroke } from '@/features/painting/stroke'

import type { PaintRaster } from './paint-renderer.ts'
import { MAX_SMUDGE_WORK, smudge, smudgeDabCount } from './smudge.ts'

type Colour = readonly [number, number, number, number]

const RED: Colour = [255, 0, 0, 255]
const BLUE: Colour = [0, 0, 255, 255]
const CLEAR: Colour = [0, 0, 0, 0]
const WIDE: SmudgeStroke['clip'] = [
  [-1000, -1000],
  [1000, -1000],
  [1000, 1000],
  [-1000, 1000],
]

/** A raster at the layer's origin: red left of `split`, blue from it. */
function halves(
  width: number,
  height: number,
  split: number,
  left: Colour = RED,
  right: Colour = BLUE,
): PaintRaster {
  const data = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set(x < split ? left : right, (y * width + x) * 4)
    }
  }
  return { image: { data, width, height }, left: 0, top: 0 }
}

function pixel(raster: PaintRaster, x: number, y: number): number[] {
  const at = ((y - raster.top) * raster.image.width + (x - raster.left)) * 4
  return [...raster.image.data.subarray(at, at + 4)]
}

function stroke(overrides: Partial<SmudgeStroke> = {}): SmudgeStroke {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    tool: 'smudge',
    strength: 80,
    brush: { size: 10, hardness: 50, spacing: 10 },
    points: [
      [10, 20, 1],
      [40, 20, 1],
    ],
    clip: WIDE,
    ...overrides,
  }
}

describe('smudge', () => {
  it('drags the colour under its start along its path', () => {
    const raster = halves(60, 40, 20)

    smudge(raster, stroke(), { x: 1, y: 1 })

    const dragged = pixel(raster, 24, 20)
    expect(dragged[0]).toBeGreaterThan(100)
    expect(pixel(raster, 24, 35)).toEqual([...BLUE])
    expect(pixel(raster, 55, 20)).toEqual([...BLUE])
  })

  it('drags further the stronger it is', () => {
    const weak = halves(60, 40, 20)
    const strong = halves(60, 40, 20)

    smudge(weak, stroke({ strength: 20 }), { x: 1, y: 1 })
    smudge(strong, stroke({ strength: 95 }), { x: 1, y: 1 })

    const at = (raster: PaintRaster): number => pixel(raster, 30, 20)[0] ?? 0
    expect(at(strong)).toBeGreaterThan(at(weak))
  })

  it('changes nothing outside its clip', () => {
    const raster = halves(60, 40, 20)
    const clip: SmudgeStroke['clip'] = [
      [0, 0],
      [27, 0],
      [27, 40],
      [0, 40],
    ]

    smudge(raster, stroke({ clip }), { x: 1, y: 1 })

    expect(pixel(raster, 24, 20)[0]).toBeGreaterThan(100)
    expect(pixel(raster, 30, 20)).toEqual([...BLUE])
  })

  it('drags see-through pixels too, taking nothing from below the layer', () => {
    const raster = halves(60, 40, 20, CLEAR, BLUE)

    smudge(raster, stroke({ strength: 95 }), { x: 1, y: 1 })

    const dragged = pixel(raster, 24, 20)
    expect(dragged[3]).toBeLessThan(200)
    expect(dragged[0]).toBe(0)
    expect(dragged[1]).toBe(0)
  })

  it('gives the same result at every scale of the layer', async () => {
    const small = halves(60, 40, 20)
    const large = halves(120, 80, 40)

    smudge(small, stroke(), { x: 1, y: 1 })
    smudge(large, stroke(), { x: 2, y: 2 })

    const shrunk = await sharp(large.image.data, {
      raw: { width: 120, height: 80, channels: 4 },
    })
      .resize(60, 40, { kernel: 'cubic' })
      .raw()
      .toBuffer()
    let difference = 0
    for (let at = 0; at < shrunk.length; at += 1) {
      difference += Math.abs((shrunk[at] ?? 0) - (small.image.data[at] ?? 0))
    }
    expect(difference / shrunk.length).toBeLessThan(6)
  })

  it('works on a raster that is not at the layer origin', () => {
    const raster = halves(60, 40, 20)
    const moved: PaintRaster = { ...raster, left: -10, top: 5 }

    smudge(
      moved,
      stroke({
        points: [
          [0, 25, 1],
          [30, 25, 1],
        ],
      }),
      { x: 1, y: 1 },
    )

    expect(pixel(moved, 14, 25)[0]).toBeGreaterThan(100)
  })

  it('never does more than a set amount of work, however large the brush and long the stroke', () => {
    const huge = stroke({
      brush: { size: 2000, hardness: 50, spacing: 1 },
      points: [
        [-1_000_000, 0, 1],
        [1_000_000, 0, 1],
      ],
    })
    const scale = { x: 1, y: 1 }
    const radius = 2000 / 2
    const area = Math.PI * radius * radius

    expect(smudgeDabCount(huge, scale) * area).toBeLessThanOrEqual(
      MAX_SMUDGE_WORK * 1.01,
    )
    expect(smudgeDabCount(huge, scale)).toBeGreaterThanOrEqual(2)
  })
})
