// @vitest-environment node
import { access, mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { srgbToLab } from '@/lib/ai/colourise'
import {
  ColouriseRunsOn,
  defaultColouriseModel,
} from '@/lib/ai/colourise-catalogue'
import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'

import { ONNX_DEVICES } from '../config/config.ts'
import { ColouriseEngine } from './colourise-engine.ts'

const WIDTH = 640
const HEIGHT = 420
const HORIZON = 0.55
const LOAD_AND_RUN_MS = 900_000

const device =
  ONNX_DEVICES.find(
    (candidate) => candidate === process.env.LEMONIFY_ONNX_DEVICE,
  ) ?? 'cpu'

/** A grey landscape: a light sky fading down to a darker, textured field. */
function greyLandscape(): Uint8Array {
  const pixels = new Uint8Array(WIDTH * HEIGHT * 3)
  let seed = 11
  const next = (): number => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
    return seed / 2_147_483_648
  }
  for (let y = 0; y < HEIGHT; y += 1)
    for (let x = 0; x < WIDTH; x += 1) {
      const sky = y < HEIGHT * HORIZON
      const grey = sky
        ? 200 - (50 * y) / HEIGHT
        : 70 + 40 * next() + (20 * (y - HEIGHT * HORIZON)) / HEIGHT
      pixels.fill(
        Math.round(grey),
        (y * WIDTH + x) * 3,
        (y * WIDTH + x) * 3 + 3,
      )
    }
  return pixels
}

function lab(pixels: Uint8Array, at: number): [number, number, number] {
  return srgbToLab(
    (pixels[at] ?? 0) / 255,
    (pixels[at + 1] ?? 0) / 255,
    (pixels[at + 2] ?? 0) / 255,
  )
}

/**
 * DDColor itself, on the CPU so it runs on any machine, or on the GPU with
 * LEMONIFY_ONNX_DEVICE=webgpu. The model is downloaded into
 * ${ONNX_MODELS_ROOT} the first time, as the app does.
 */
describe('Colourise with DDColor', () => {
  let root = ''
  const engine = new ColouriseEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'ddcolor-'))
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    'gives a grey photo colour, keeping its size, its lightness (but for 8-bit rounding and colours clipped to sRGB) and the licence beside the model',
    async () => {
      const raw = {
        raw: { width: WIDTH, height: HEIGHT, channels: 3 },
      } as const
      const before = greyLandscape()
      const input = path.join(root, 'grey.png')
      await sharp(before, raw).png().toFile(input)
      const output = path.join(root, 'colour.png')
      const model = defaultColouriseModel(
        AiToolId.Colourise,
        ColouriseRunsOn.Server,
      )
      const done = await engine.run(
        {
          tool: AiToolId.Colourise,
          settings: { model: model.name, strength: 100 },
          requests: [{ id: 'grey', input, output }],
        },
        () => {},
      ).result
      expect(done).toEqual([{ id: 'grey', width: WIDTH, height: HEIGHT }])
      const after = await sharp(output).removeAlpha().raw().toBuffer()
      let largestDrift = 0
      let drift = 0
      let chroma = 0
      const count = WIDTH * HEIGHT
      for (let pixel = 0; pixel < count; pixel += 1) {
        const [beforeL] = lab(before, pixel * 3)
        const [afterL, a, b] = lab(after, pixel * 3)
        largestDrift = Math.max(largestDrift, Math.abs(afterL - beforeL))
        drift += Math.abs(afterL - beforeL)
        chroma += Math.hypot(a, b)
      }
      expect(drift / count).toBeLessThan(1)
      expect(largestDrift).toBeLessThan(6)
      expect(chroma / count).toBeGreaterThan(3)
      await access(
        path.join(ONNX_MODELS_ROOT, model.directory, model.licenceFile.name),
      )
    },
    LOAD_AND_RUN_MS,
  )
})
