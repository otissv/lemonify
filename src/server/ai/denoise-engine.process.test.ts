// @vitest-environment node
import { access, mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { DenoiseRunsOn, defaultDenoiseModel } from '@/lib/ai/denoise-catalogue'
import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'

import { ONNX_DEVICES } from '../config/config.ts'
import { DenoiseEngine } from './denoise-engine.ts'

const WIDTH = 600
const HEIGHT = 400
const NOISE = 40
const LOAD_AND_RUN_MS = 900_000

const device =
  ONNX_DEVICES.find(
    (candidate) => candidate === process.env.LEMONIFY_ONNX_DEVICE,
  ) ?? 'cpu'

/** A smooth picture: soft gradients that denoising should give back. */
function clean(): Uint8Array {
  const pixels = new Uint8Array(WIDTH * HEIGHT * 3)
  for (let y = 0; y < HEIGHT; y += 1)
    for (let x = 0; x < WIDTH; x += 1) {
      const at = (y * WIDTH + x) * 3
      pixels[at] = Math.round(60 + (140 * x) / WIDTH)
      pixels[at + 1] = Math.round(90 + (100 * y) / HEIGHT)
      pixels[at + 2] = Math.round(150 - (80 * x) / WIDTH)
    }
  return pixels
}

/** The same picture with fixed, seeded noise, so every run sees the same. */
function noisy(pixels: Uint8Array): Uint8Array {
  let seed = 7
  const next = (): number => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
    return seed / 2_147_483_648
  }
  const out = new Uint8Array(pixels.length)
  for (let at = 0; at < pixels.length; at += 1)
    out[at] = Math.min(
      255,
      Math.max(0, Math.round((pixels[at] ?? 0) + (next() - 0.5) * NOISE * 2)),
    )
  return out
}

function psnr(a: Uint8Array, b: Uint8Array): number {
  let sum = 0
  for (let at = 0; at < a.length; at += 1) {
    const difference = (a[at] ?? 0) - (b[at] ?? 0)
    sum += difference * difference
  }
  return 10 * Math.log10((255 * 255) / (sum / a.length))
}

/**
 * SCUNet itself, on the CPU so it runs on any machine, or on the GPU with
 * LEMONIFY_ONNX_DEVICE=webgpu. The model is downloaded into
 * ${ONNX_MODELS_ROOT} the first time, as the app does.
 */
describe('Denoise with SCUNet', () => {
  let root = ''
  const engine = new DenoiseEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'scunet-'))
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    'takes the noise out of a picture larger than one square, keeping its size and licence beside the model',
    async () => {
      const original = clean()
      const raw = {
        raw: { width: WIDTH, height: HEIGHT, channels: 3 },
      } as const
      const input = path.join(root, 'noisy.png')
      const before = noisy(original)
      await sharp(before, raw).png().toFile(input)
      const output = path.join(root, 'denoised.png')
      const model = defaultDenoiseModel(AiToolId.Denoise, DenoiseRunsOn.Server)
      const done = await engine.run(
        {
          tool: AiToolId.Denoise,
          settings: { model: model.name },
          requests: [{ id: 'noisy', input, output }],
        },
        () => {},
      ).result
      expect(done).toEqual([{ id: 'noisy', width: WIDTH, height: HEIGHT }])
      const after = await sharp(output).removeAlpha().raw().toBuffer()
      const gain = psnr(original, after) - psnr(original, before)
      expect(gain).toBeGreaterThan(5)
      await access(
        path.join(ONNX_MODELS_ROOT, model.directory, model.licenceFile.name),
      )
    },
    LOAD_AND_RUN_MS,
  )
})
