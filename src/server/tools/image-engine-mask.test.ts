// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { Mask } from '@/features/masks/mask'
import type { Canvas } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'

import { EngineTargetKind, SharpImageEngine } from './image-engine.ts'
import type { EngineStep } from './image-engine.ts'

const CANVAS: Canvas = { width: 40, height: 30, background: '#ff0000' }
const SOURCE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10'

let directory = ''
let blueFile = ''

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-engine-mask-'))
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

const LEFT_HALF: Mask = {
  density: 100,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [20, 30] },
    },
  ],
}

function maskStep(mask: Mask, images: Record<string, string> = {}): EngineStep {
  return { kind: 'mask', mask, space: { width: 40, height: 30 }, images }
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

describe('the server draws a mask layer (masks decision 2)', () => {
  it('makes the picture below it transparent where its mask is black, and keeps it where white', async () => {
    const picture = await pixels([maskStep(LEFT_HALF)])

    expect(at(picture, 5, 5)).toEqual([255, 0, 0, 255])
    expect(at(picture, 30, 5)).toEqual([0, 0, 0, 0])
  })

  it('shows partly where the mask is grey', async () => {
    const picture = await pixels([maskStep({ ...LEFT_HALF, density: 50 })])

    expect(at(picture, 30, 5)[3]).toBe(128)
  })

  it('leaves the steps after it alone', async () => {
    const picture = await pixels([
      maskStep(LEFT_HALF),
      { kind: 'layer', path: blueFile, ...DEFAULT_LAYER_SETTINGS },
    ])

    expect(at(picture, 30, 5)).toEqual([0, 0, 255, 255])
  })

  it('reads its library images from the files the plan gives', async () => {
    const mask: Mask = {
      density: 100,
      steps: [
        {
          op: 'image',
          mode: 'add',
          strength: 100,
          image: {
            sourceId: SOURCE,
            channel: 'alpha',
            fit: 'stretch',
            anchor: 'centre',
            x: 0,
            y: 0,
            scale: 100,
            rotation: 0,
          },
        },
      ],
    }
    const picture = await pixels([maskStep(mask, { [SOURCE]: blueFile })])

    expect(at(picture, 30, 5)).toEqual([255, 0, 0, 255])
  })

  it('stretches its mask over a picture whose size steps before it changed', async () => {
    const picture = await pixels([
      {
        kind: 'sharp',
        id: crypto.randomUUID(),
        op: 'resize',
        options: { width: 80, height: 60, fit: 'fill' },
        enabled: true,
      },
      maskStep(LEFT_HALF),
    ])

    expect(at(picture, 35, 5)[3]).toBe(255)
    expect(at(picture, 45, 5)[3]).toBe(0)
  })
})
