// @vitest-environment node
import { access, mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  LowLightRunsOn,
  defaultLowLightModel,
} from '@/lib/ai/low-light-catalogue'
import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'

import { ONNX_DEVICES } from '../config/config.ts'
import { LowLightEngine } from './low-light-engine.ts'

const WIDTH = 640
const HEIGHT = 360
const DARKEN = 0.15
const LOAD_AND_RUN_MS = 900_000

const device =
  ONNX_DEVICES.find(
    (candidate) => candidate === process.env.LEMONIFY_ONNX_DEVICE,
  ) ?? 'cpu'

/** A colourful scene with soft shapes, made dark as a photo taken at night. */
function darkScene(): Buffer {
  const pixels = Buffer.alloc(WIDTH * HEIGHT * 3)
  for (let y = 0; y < HEIGHT; y += 1)
    for (let x = 0; x < WIDTH; x += 1) {
      const at = (y * WIDTH + x) * 3
      pixels[at] = Math.round(DARKEN * (120 + 100 * Math.sin(x / 40)))
      pixels[at + 1] = Math.round(DARKEN * (120 + 100 * Math.cos(y / 30)))
      pixels[at + 2] = Math.round(DARKEN * (120 + 100 * Math.sin((x + y) / 55)))
    }
  return pixels
}

/** The mean brightness of a picture, 0 to 255. */
async function brightness(file: string): Promise<number> {
  const { channels } = await sharp(file).greyscale().stats()
  return channels[0]?.mean ?? 0
}

/**
 * HVI-CIDNet itself, on the CPU so it runs on any machine, or on the GPU with
 * LEMONIFY_ONNX_DEVICE=webgpu. The model is downloaded into
 * ${ONNX_MODELS_ROOT} the first time, as the app does. The picture is larger
 * than one square, so it is cut into overlapping squares (decision 73).
 */
describe('Low-light enhance with HVI-CIDNet', () => {
  let root = ''
  const engine = new LowLightEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'cidnet-'))
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    'brightens a dark picture, keeping its size, with the licence beside the model',
    async () => {
      const dark = path.join(root, 'dark.png')
      await sharp(darkScene(), {
        raw: { width: WIDTH, height: HEIGHT, channels: 3 },
      })
        .png()
        .toFile(dark)
      const output = path.join(root, 'bright.png')
      const model = defaultLowLightModel(LowLightRunsOn.Server)
      const done = await engine.run(
        {
          tool: AiToolId.LowLight,
          settings: { model: model.name, strength: 100 },
          requests: [{ id: 'dark', input: dark, output }],
        },
        () => {},
      ).result
      expect(done).toEqual([{ id: 'dark', width: WIDTH, height: HEIGHT }])
      await access(
        path.join(ONNX_MODELS_ROOT, model.directory, model.licenceFile.name),
      )
      expect(await brightness(output)).toBeGreaterThan(
        2 * (await brightness(dark)),
      )
    },
    LOAD_AND_RUN_MS,
  )
})
