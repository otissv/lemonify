// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { BrushStroke, Stroke } from '@/features/painting/stroke'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'

import { storedStroke } from '../painting/stroke-records.ts'
import type { StrokeRecord } from '../painting/stroke-records.ts'
import { compositeLayer } from './layer-compositor.ts'
import type { EngineLayer, RawImage } from './layer-compositor.ts'
import type { PaintStroke } from './paint-renderer.ts'

type Colour = readonly [number, number, number, number]

const WHITE: Colour = [255, 255, 255, 255]
const BLUE: Colour = [0, 0, 255, 255]
const GREEN: Colour = [0, 255, 0, 255]
const CANVAS: Stroke['clip'] = [
  [0, 0],
  [20, 0],
  [20, 20],
  [0, 20],
]
/** Across the middle of the canvas, from well left of a 10 × 10 image in the middle to well right of it. */
const ACROSS: BrushStroke['points'] = [
  [2, 10, 1],
  [18, 10, 1],
]

let directory = ''

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-painted-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

function solid(width: number, height: number, [r, g, b, a]: Colour): RawImage {
  const data = Buffer.alloc(width * height * 4)
  for (let at = 0; at < data.length; at += 4) data.set([r, g, b, a], at)
  return { data, width, height }
}

async function imageFile(width: number, height: number): Promise<string> {
  const file = path.join(directory, `blue-${width}x${height}.png`)
  const image = solid(width, height, BLUE)
  await sharp(image.data, { raw: { width, height, channels: 4 } })
    .png()
    .toFile(file)
  return file
}

function paint(id: number, points: BrushStroke['points'], size = 2): Stroke {
  return {
    id: `00000000-0000-4000-8000-${id.toString().padStart(12, '0')}`,
    tool: 'paint',
    colour: '#00ff00',
    brush: { size, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points,
    clip: CANVAS,
  }
}

function smear(id: number, points: BrushStroke['points']): Stroke {
  return {
    id: `00000000-0000-4000-8000-${id.toString().padStart(12, '0')}`,
    tool: 'smudge',
    strength: 90,
    brush: { size: 4, hardness: 50, spacing: 10 },
    points,
    clip: CANVAS,
  }
}

function eraser(id: number, points: BrushStroke['points']): Stroke {
  return {
    id: `00000000-0000-4000-8000-${id.toString().padStart(12, '0')}`,
    tool: 'eraser',
    brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points,
    clip: CANVAS,
  }
}

function painting(strokes: ReadonlyArray<Stroke>): PaintStroke[] {
  const chain: PaintStroke[] = []
  let parent: StrokeRecord | null = null
  for (const stroke of strokes) {
    parent = storedStroke(stroke, parent)
    chain.push({ stroke: parent.stroke, digest: parent.digest })
  }
  return chain
}

function layer(
  file: string | undefined,
  strokes: ReadonlyArray<Stroke>,
  settings: Partial<EngineLayer> = {},
): EngineLayer {
  return {
    kind: 'layer',
    ...(file === undefined ? {} : { path: file }),
    painting: painting(strokes),
    ...DEFAULT_LAYER_SETTINGS,
    ...settings,
  }
}

function pixel(image: RawImage, x: number, y: number): Colour {
  const at = (y * image.width + x) * 4
  return [
    image.data[at] ?? -1,
    image.data[at + 1] ?? -1,
    image.data[at + 2] ?? -1,
    image.data[at + 3] ?? -1,
  ]
}

describe('a painted image layer', () => {
  it('draws its painting over its image, and keeps paint that goes past the image', async () => {
    const out = await compositeLayer(
      solid(20, 20, WHITE),
      layer(await imageFile(10, 10), [paint(1, ACROSS)]),
    )

    expect([out.width, out.height]).toEqual([20, 20])
    expect(pixel(out, 10, 10)).toEqual(GREEN)
    expect(pixel(out, 3, 10)).toEqual(GREEN)
    expect(pixel(out, 10, 13)).toEqual(BLUE)
    expect(pixel(out, 1, 1)).toEqual(WHITE)
  })

  it('cuts paint off at the canvas edge when the layer is moved, and shows it again when it is moved back', async () => {
    const file = await imageFile(10, 10)
    const moved = await compositeLayer(
      solid(20, 20, WHITE),
      layer(file, [paint(1, ACROSS)], { x: 8 }),
    )
    const back = await compositeLayer(
      solid(20, 20, WHITE),
      layer(file, [paint(1, ACROSS)], { x: 0 }),
    )

    expect([moved.width, moved.height]).toEqual([20, 20])
    expect(pixel(moved, 19, 10)).toEqual(GREEN)
    expect(pixel(moved, 5, 10)).toEqual(WHITE)
    expect(pixel(back, 3, 10)).toEqual(GREEN)
  })

  it('scales the image and its painting together', async () => {
    const dot = paint(1, [[12, 7, 1]], 2)
    const out = await compositeLayer(
      solid(20, 20, WHITE),
      layer(await imageFile(10, 10), [dot], { scale: 200 }),
    )

    expect(pixel(out, 14, 4)).toEqual(GREEN)
    expect(pixel(out, 13, 3)).toEqual(GREEN)
    expect(pixel(out, 12, 7)).toEqual(BLUE)
  })

  it('turns the image and its painting together', async () => {
    const right = paint(1, [
      [11, 10, 1],
      [14, 10, 1],
    ])
    const out = await compositeLayer(
      solid(20, 20, WHITE),
      layer(await imageFile(10, 10), [right], { rotation: 90 }),
    )

    expect(pixel(out, 9, 12)).toEqual(GREEN)
    expect(pixel(out, 12, 9)).toEqual(BLUE)
  })

  it('keeps the strokes where they are on the canvas when the layer is given an image of another size', async () => {
    const strokes = [paint(1, ACROSS)]
    const large = await compositeLayer(
      solid(20, 20, WHITE),
      layer(await imageFile(10, 10), strokes),
    )
    const small = await compositeLayer(
      solid(20, 20, WHITE),
      layer(await imageFile(4, 4), strokes),
    )

    for (const out of [large, small]) {
      expect(pixel(out, 3, 10)).toEqual(GREEN)
      expect(pixel(out, 10, 10)).toEqual(GREEN)
      expect(pixel(out, 17, 10)).toEqual(GREEN)
    }
    expect(pixel(large, 6, 6)).toEqual(BLUE)
    expect(pixel(small, 6, 6)).toEqual(WHITE)
  })

  it('paints an empty layer as a blank surface', async () => {
    const out = await compositeLayer(
      solid(20, 20, WHITE),
      layer(undefined, [paint(1, ACROSS)]),
    )

    expect(pixel(out, 3, 10)).toEqual(GREEN)
    expect(pixel(out, 3, 14)).toEqual(WHITE)
  })

  it("erases the layer's image and paint alike, showing what is under the layer", async () => {
    const down: BrushStroke['points'] = [
      [10, 2, 1],
      [10, 18, 1],
    ]
    const out = await compositeLayer(
      solid(20, 20, WHITE),
      layer(await imageFile(10, 10), [paint(1, ACROSS), eraser(2, down)]),
    )

    expect(pixel(out, 10, 10)).toEqual(WHITE)
    expect(pixel(out, 10, 7)).toEqual(WHITE)
    expect(pixel(out, 4, 10)).toEqual(GREEN)
    expect(pixel(out, 13, 7)).toEqual(BLUE)
  })

  it('erases an image that has no paint', async () => {
    const out = await compositeLayer(
      solid(20, 20, WHITE),
      layer(await imageFile(10, 10), [eraser(1, [[10, 10, 1]])]),
    )

    expect(pixel(out, 10, 10)).toEqual(WHITE)
    expect(pixel(out, 6, 6)).toEqual(BLUE)
  })

  it('erases the image where it is placed when the layer is scaled and turned', async () => {
    const out = await compositeLayer(
      solid(20, 20, WHITE),
      layer(await imageFile(10, 10), [eraser(1, [[11, 10, 1]])], {
        scale: 150,
        rotation: 90,
      }),
    )

    expect(pixel(out, 10, 11)).toEqual(WHITE)
    expect(pixel(out, 10, 5)).toEqual(BLUE)
    expect(pixel(out, 3, 10)).toEqual(BLUE)
  })

  it('paints over what it erased: strokes act on the image in the order they were made', async () => {
    const out = await compositeLayer(
      solid(20, 20, WHITE),
      layer(await imageFile(10, 10), [
        eraser(1, [
          [6, 10, 1],
          [14, 10, 1],
        ]),
        paint(2, [[10, 10, 1]], 4),
      ]),
    )

    expect(pixel(out, 10, 10)).toEqual(GREEN)
    expect(pixel(out, 7, 10)).toEqual(WHITE)
    expect(pixel(out, 7, 6)).toEqual(BLUE)
  })

  it("smudges the layer's own image, never what is under the layer", async () => {
    const across: BrushStroke['points'] = [
      [12, 10, 1],
      [18, 10, 1],
    ]
    const file = await imageFile(10, 10)
    const onNothing = await compositeLayer(
      solid(20, 20, [0, 0, 0, 0]),
      layer(file, [smear(1, across)]),
    )
    const onGreen = await compositeLayer(
      solid(20, 20, GREEN),
      layer(file, [smear(1, across)]),
    )

    const dragged = pixel(onNothing, 16, 10)
    expect(dragged[2]).toBeGreaterThan(100)
    expect(dragged[3]).toBeGreaterThan(50)
    expect([dragged[0], dragged[1]]).toEqual([0, 0])
    expect(pixel(onGreen, 16, 10)[2]).toBeGreaterThan(50)
    expect(pixel(onGreen, 1, 1)).toEqual(GREEN)
  })

  it('draws an empty layer with no painting as nothing', async () => {
    const out = await compositeLayer(solid(20, 20, WHITE), layer(undefined, []))

    expect(pixel(out, 10, 10)).toEqual(WHITE)
  })
})
