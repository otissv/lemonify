// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { Canvas } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'

import { EngineTargetKind, SharpImageEngine } from './image-engine.ts'
import type { EngineStep } from './image-engine.ts'

const WIDTH = 40
const HEIGHT = 30
const CANVAS: Canvas = { width: WIDTH, height: HEIGHT, background: '#ff0000' }
const CHANNELS = 4

let directory = ''

/** A picture the size of the canvas: blue at `alpha` on the left half, clear on the right. */
async function leftHalf(alpha: number): Promise<string> {
  const file = path.join(directory, `left-${alpha}.png`)
  const data = Buffer.alloc(WIDTH * HEIGHT * CHANNELS)
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH / 2; x += 1) {
      const at = (y * WIDTH + x) * CHANNELS
      data[at + 2] = 255
      data[at + 3] = alpha
    }
  }
  await sharp(data, {
    raw: { width: WIDTH, height: HEIGHT, channels: CHANNELS },
  })
    .png()
    .toFile(file)
  return file
}

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-engine-clip-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

const NEGATE: EngineStep = {
  kind: 'sharp',
  id: crypto.randomUUID(),
  op: 'negate',
  options: { alpha: false },
  enabled: true,
}

function layer(file: string): EngineStep {
  return { kind: 'layer', path: file, ...DEFAULT_LAYER_SETTINGS }
}

function clipped(
  base: ReadonlyArray<EngineStep>,
  steps: ReadonlyArray<EngineStep>,
): EngineStep {
  return {
    kind: 'clipped',
    base,
    baseStepIds: base.map((_, index) => `base-${index}`),
    steps,
    stepIds: steps.map((_, index) => `step-${index}`),
  }
}

async function pixelAt(
  steps: ReadonlyArray<EngineStep>,
  x: number,
): Promise<number[]> {
  const output = path.join(directory, `${crypto.randomUUID()}.png`)
  await new SharpImageEngine().render({
    input: { kind: 'canvas', canvas: CANVAS },
    steps,
    target: { kind: EngineTargetKind.Intermediate },
    output,
  })
  const { data } = await sharp(output)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const at = (Math.floor(HEIGHT / 2) * WIDTH + x) * CHANNELS
  return [...data.subarray(at, at + CHANNELS)]
}

describe('steps clipped to a base on the server (masks decision 14)', () => {
  it('shows the clipped steps only where the base has pixels', async () => {
    const steps = [clipped([layer(await leftHalf(255))], [NEGATE])]

    expect(await pixelAt(steps, 5)).toEqual([255, 255, 0, 255])
    expect(await pixelAt(steps, 35)).toEqual([255, 0, 0, 255])
  })

  it('reads only the base drawn alone, not the picture under it', async () => {
    const green = path.join(directory, 'green.png')
    await sharp({
      create: {
        width: WIDTH,
        height: HEIGHT,
        channels: 4,
        background: '#00ff00',
      },
    })
      .png()
      .toFile(green)
    const steps = [clipped([layer(await leftHalf(255))], [layer(green)])]

    expect(await pixelAt(steps, 5)).toEqual([0, 255, 0, 255])
    expect(await pixelAt(steps, 35)).toEqual([255, 0, 0, 255])
  })

  it('shows the clipped steps partly where the base is partly clear', async () => {
    const steps = [clipped([layer(await leftHalf(128))], [NEGATE])]
    const [red, green, blue, alpha] = await pixelAt(steps, 5)
    const baseOnly = await pixelAt([layer(await leftHalf(128))], 5)
    const negated = baseOnly.map((value, index) =>
      index === 3 ? value : 255 - value,
    )
    const share = 128 / 255
    const expected = baseOnly.map((value, index) =>
      Math.round(value + ((negated[index] ?? 0) - value) * share),
    )

    for (const [index, value] of [red, green, blue, alpha].entries()) {
      expect(
        Math.abs((value ?? 0) - (expected[index] ?? 0)),
      ).toBeLessThanOrEqual(2)
    }
  })
})
