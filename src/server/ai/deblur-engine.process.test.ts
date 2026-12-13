// @vitest-environment node
import { access, mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AiToolId, DeblurBlur } from '@/features/ai/ai-tools'
import { DeblurRunsOn, deblurModelFor } from '@/lib/ai/deblur-catalogue'
import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'

import { ONNX_DEVICES } from '../config/config.ts'
import { DeblurEngine } from './deblur-engine.ts'

const WIDTH = 160
const HEIGHT = 120
const STRIPE = 6
const MOTION_LENGTH = 9
const DEFOCUS_SIGMA = 2
const LOAD_AND_RUN_MS = 900_000

const device =
  ONNX_DEVICES.find(
    (candidate) => candidate === process.env.LEMONIFY_ONNX_DEVICE,
  ) ?? 'cpu'

/** Sharp black and white checks, the kind of edges blur takes away. */
function checks(): Buffer {
  const pixels = Buffer.alloc(WIDTH * HEIGHT * 3)
  for (let y = 0; y < HEIGHT; y += 1)
    for (let x = 0; x < WIDTH; x += 1) {
      const white = (Math.floor(x / STRIPE) + Math.floor(y / STRIPE)) % 2 === 0
      pixels.fill(
        white ? 230 : 25,
        (y * WIDTH + x) * 3,
        (y * WIDTH + x) * 3 + 3,
      )
    }
  return pixels
}

/** How sharp a picture is: the mean step between neighbouring pixels. */
async function sharpness(file: string): Promise<number> {
  const { data, info } = await sharp(file)
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true })
  let sum = 0
  for (let y = 0; y < info.height; y += 1)
    for (let x = 1; x < info.width; x += 1)
      sum += Math.abs(
        (data[y * info.width + x] ?? 0) - (data[y * info.width + x - 1] ?? 0),
      )
  return sum / (info.height * (info.width - 1))
}

const RAW = { raw: { width: WIDTH, height: HEIGHT, channels: 3 } } as const

/**
 * Restormer itself, on the CPU so it runs on any machine, or on the GPU with
 * LEMONIFY_ONNX_DEVICE=webgpu. The models are downloaded into
 * ${ONNX_MODELS_ROOT} the first time, as the app does.
 */
describe('Deblur with Restormer', () => {
  let root = ''
  const engine = new DeblurEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'restormer-'))
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  async function deblurred(blur: DeblurBlur, blurred: string): Promise<string> {
    const output = path.join(root, `${blur}-sharp.png`)
    const done = await engine.run(
      {
        tool: AiToolId.Deblur,
        settings: { blur, strength: 100 },
        requests: [{ id: blur, input: blurred, output }],
      },
      () => {},
    ).result
    expect(done).toEqual([{ id: blur, width: WIDTH, height: HEIGHT }])
    const model = deblurModelFor(blur, DeblurRunsOn.Server)
    await access(
      path.join(ONNX_MODELS_ROOT, model.directory, model.licenceFile.name),
    )
    return output
  }

  it(
    'sharpens a picture blurred sideways, keeping its size, with the licence beside the model',
    async () => {
      const blurred = path.join(root, 'motion.png')
      const kernel = Array.from({ length: 3 * MOTION_LENGTH }, (_, index) =>
        index >= MOTION_LENGTH && index < 2 * MOTION_LENGTH ? 1 : 0,
      )
      await sharp(checks(), RAW)
        .convolve({ width: MOTION_LENGTH, height: 3, kernel })
        .png()
        .toFile(blurred)
      const output = await deblurred(DeblurBlur.Motion, blurred)
      expect(await sharpness(output)).toBeGreaterThan(
        1.2 * (await sharpness(blurred)),
      )
    },
    LOAD_AND_RUN_MS,
  )

  it(
    'sharpens a picture out of focus with the defocus model',
    async () => {
      const blurred = path.join(root, 'focus.png')
      await sharp(checks(), RAW).blur(DEFOCUS_SIGMA).png().toFile(blurred)
      const output = await deblurred(DeblurBlur.Focus, blurred)
      expect(await sharpness(output)).toBeGreaterThan(
        1.2 * (await sharpness(blurred)),
      )
    },
    LOAD_AND_RUN_MS,
  )
})
