// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { Mask } from '@/features/masks/mask'
import type { Canvas } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { LayerSettings } from '@/features/pipeline/layer'

import { EngineTargetKind, SharpImageEngine } from './image-engine.ts'
import type { EngineStep } from './image-engine.ts'

const CANVAS: Canvas = { width: 40, height: 30, background: '#ff0000' }

let directory = ''
let blueFile = ''

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-engine-step-mask-'))
  blueFile = path.join(directory, 'blue.png')
  await sharp({
    create: { width: 40, height: 30, channels: 4, background: '#0000ff' },
  })
    .png()
    .toFile(blueFile)
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

function rectangle(right: number): Mask {
  return {
    density: 100,
    steps: [
      {
        op: 'shape',
        mode: 'add',
        strength: 100,
        shape: { kind: 'rectangle', from: [0, 0], to: [right, 30] },
      },
    ],
  }
}

const NEGATE: EngineStep = {
  kind: 'sharp',
  id: crypto.randomUUID(),
  op: 'negate',
  options: {},
  enabled: true,
}

function masked(
  mask: Mask,
  steps: ReadonlyArray<EngineStep>,
  placement?: LayerSettings,
): EngineStep {
  return {
    kind: 'masked',
    mask: {
      mask,
      canvas: { width: 40, height: 30 },
      images: {},
      ...(placement === undefined ? {} : { placement }),
    },
    steps,
    stepIds: steps.map((_, index) => `step-${index}`),
  }
}

async function pixels(
  steps: ReadonlyArray<EngineStep>,
): Promise<{ data: Buffer; width: number }> {
  const output = path.join(directory, `${crypto.randomUUID()}.png`)
  await new SharpImageEngine().render({
    input: { kind: 'canvas', canvas: CANVAS },
    steps,
    target: { kind: EngineTargetKind.Intermediate },
    output,
  })
  const { data, info } = await sharp(output)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { data, width: info.width }
}

function at(
  picture: { data: Buffer; width: number },
  x: number,
  y: number,
): number[] {
  const start = (y * picture.width + x) * 4
  return [...picture.data.subarray(start, start + 4)]
}

describe('the server draws a step through its own mask (masks decisions 3, 5 and 7)', () => {
  it('changes the picture only where the mask shows', async () => {
    const picture = await pixels([masked(rectangle(20), [NEGATE])])

    expect(at(picture, 5, 5)).toEqual([0, 255, 255, 255])
    expect(at(picture, 30, 5)).toEqual([255, 0, 0, 255])
  })

  it("shows an AI step's kept result evenly over the picture before it by a mask with no steps and a lower density, as Deblur's Strength does (AI tools decision 70)", async () => {
    const picture = await pixels([
      masked({ density: 60, steps: [] }, [{ kind: 'replace', path: blueFile }]),
    ])

    for (const [x, y] of [
      [0, 0],
      [39, 29],
    ] as const) {
      const [red, green, blue, alpha] = at(picture, x, y)
      expect(Math.abs((red ?? 0) - 153)).toBeLessThanOrEqual(1)
      expect(green).toBe(0)
      expect(Math.abs((blue ?? 0) - 102)).toBeLessThanOrEqual(1)
      expect(alpha).toBe(255)
    }
  })

  it('mixes the picture before and after the step where the mask is grey', async () => {
    const picture = await pixels([
      masked({ ...rectangle(20), density: 50 }, [NEGATE]),
    ])

    const [red, green, blue] = at(picture, 30, 5)
    expect(Math.abs((red ?? 0) - 128)).toBeLessThanOrEqual(1)
    expect(Math.abs((green ?? 0) - 128)).toBeLessThanOrEqual(1)
    expect(Math.abs((blue ?? 0) - 128)).toBeLessThanOrEqual(1)
  })

  it('hides the parts of a layer its mask hides, over the canvas when pinned', async () => {
    const layer: EngineStep = {
      kind: 'layer',
      path: blueFile,
      ...DEFAULT_LAYER_SETTINGS,
      scale: 50,
    }
    const picture = await pixels([masked(rectangle(10), [layer])])

    expect(at(picture, 12, 15)).toEqual([255, 0, 0, 255])
  })

  it("moves and scales the mask with its layer when it follows the layer's placement", async () => {
    const settings = { ...DEFAULT_LAYER_SETTINGS, scale: 50 }
    const layer: EngineStep = { kind: 'layer', path: blueFile, ...settings }
    const picture = await pixels([masked(rectangle(10), [layer], settings)])

    expect(at(picture, 12, 15)).toEqual([0, 0, 255, 255])
    expect(at(picture, 17, 15)).toEqual([255, 0, 0, 255])
    expect(at(picture, 25, 15)).toEqual([255, 0, 0, 255])
  })

  it("follows an embedded document layer's placement too", async () => {
    const settings = { ...DEFAULT_LAYER_SETTINGS, x: 10 }
    const embedded: EngineStep = {
      kind: 'embedded-document',
      input: { kind: 'file', path: blueFile },
      steps: [],
      ...settings,
    }
    const picture = await pixels([masked(rectangle(20), [embedded], settings)])

    expect(at(picture, 15, 15)).toEqual([0, 0, 255, 255])
    expect(at(picture, 25, 15)).toEqual([0, 0, 255, 255])
    expect(at(picture, 35, 15)).toEqual([255, 0, 0, 255])
  })

  it('keeps the size a masked step gives the picture', async () => {
    const resize: EngineStep = {
      kind: 'sharp',
      id: crypto.randomUUID(),
      op: 'resize',
      options: { width: 20, height: 15, fit: 'fill' },
      enabled: true,
    }
    const picture = await pixels([masked(rectangle(20), [resize, NEGATE])])

    expect(picture.width).toBe(20)
    expect(at(picture, 2, 2)).toEqual([0, 255, 255, 255])
    expect(at(picture, 15, 2)).toEqual([255, 0, 0, 255])
  })

  it("shows an AI step's result only where its mask shows, over the picture before it", async () => {
    const picture = await pixels([
      masked(rectangle(20), [{ kind: 'replace', path: blueFile }]),
    ])

    expect(at(picture, 5, 5)).toEqual([0, 0, 255, 255])
    expect(at(picture, 30, 5)).toEqual([255, 0, 0, 255])
  })

  it('stretches the picture before over a result of another size', async () => {
    const large = path.join(directory, 'large.png')
    await sharp({
      create: { width: 80, height: 60, channels: 4, background: '#00ff00' },
    })
      .png()
      .toFile(large)

    const picture = await pixels([
      masked(rectangle(20), [{ kind: 'replace', path: large }]),
    ])

    expect(picture.width).toBe(80)
    expect(at(picture, 10, 10)).toEqual([0, 255, 0, 255])
    expect(at(picture, 70, 10)).toEqual([255, 0, 0, 255])
  })
})
