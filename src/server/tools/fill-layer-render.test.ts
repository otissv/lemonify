// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  createColourLayerStep,
  createGradientLayerStep,
} from '@/features/pipeline/fill-layer-kinds'
import type { FillLayerStep } from '@/features/pipeline/fill-layer-kinds'
import { planPipeline } from '@/features/pipeline/plan/plan-pipeline'

import { compositeLayer } from './layer-compositor.ts'
import type { RawImage } from './layer-compositor.ts'

const WIDTH = 40
const HEIGHT = 20
const CANVAS = canvasOfSize(WIDTH, HEIGHT)

function clear(): RawImage {
  return {
    data: Buffer.alloc(WIDTH * HEIGHT * 4),
    width: WIDTH,
    height: HEIGHT,
  }
}

function pixel(image: RawImage, x: number, y: number): number[] {
  const at = (y * image.width + x) * 4
  return [...image.data.subarray(at, at + 4)]
}

async function drawn(step: FillLayerStep): Promise<RawImage> {
  const plan = await planPipeline(CANVAS, [step], {
    aiResultPath: async () => undefined,
    source: async () => undefined,
    used: async () => undefined,
    painting: async () => undefined,
    depth: async () => undefined,
    lut: async () => undefined,
  })
  const [layer] = plan.steps
  if (layer?.kind !== 'layer') throw new Error('A fill layer plans as a layer.')
  return compositeLayer(clear(), layer)
}

describe('a fill layer drawn on the server (fill layers to-do)', () => {
  it('covers the whole canvas with its colour, faded by the layer opacity', async () => {
    const picture = await drawn({
      ...createColourLayerStep({ colour: '#336699' }),
      opacity: 50,
    })
    for (const [x, y] of [
      [0, 0],
      [WIDTH - 1, HEIGHT - 1],
      [20, 10],
    ] as const) {
      const [r, g, b, a] = pixel(picture, x, y)
      expect([r, g, b]).toEqual([0x33, 0x66, 0x99])
      expect(a).toBeGreaterThanOrEqual(127)
      expect(a).toBeLessThanOrEqual(128)
    }
  })

  it('draws its gradient from start to end across the canvas', async () => {
    const picture = await drawn(createGradientLayerStep())
    const left = pixel(picture, 0, 10)
    const middle = pixel(picture, 20, 10)
    const right = pixel(picture, WIDTH - 1, 10)
    expect(left[0]).toBeLessThan(10)
    expect(right[0]).toBeGreaterThan(245)
    expect(middle[0]).toBeGreaterThan(110)
    expect(middle[0]).toBeLessThan(145)
    expect(left[3]).toBe(255)
    expect(right[3]).toBe(255)
  })

  it('is placed like any layer: moved, it leaves the canvas it moved off clear', async () => {
    const picture = await drawn({ ...createColourLayerStep(), x: 10 })
    expect(pixel(picture, 5, 10)[3]).toBe(0)
    expect(pixel(picture, 15, 10)[3]).toBe(255)
  })
})
