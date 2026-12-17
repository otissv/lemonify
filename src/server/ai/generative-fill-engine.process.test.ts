// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { ClipTokenizer } from '@/lib/ai/clip-tokenizer'
import fixture from '@/lib/ai/clip-tokenizer.fixture.json' with { type: 'json' }
import { defaultGenerativeFillModel } from '@/lib/ai/generative-fill-catalogue'
import { inpaintCrop } from '@/lib/ai/inpaint'
import {
  ONNX_MODELS_ROOT,
  installGenerativeFillModel,
} from '@/lib/ai/onnx-models'

import { ONNX_DEVICES } from '../config/config.ts'
import { keptDifference } from './fill-measures.ts'
import { GenerativeFillEngine } from './generative-fill-engine.ts'
import { storedAreaPng } from './stored-area.ts'

const WIDTH = 960
const HEIGHT = 640
const LOAD_AND_RUN_MS = 1_800_000
const BOX = { left: 380, top: 380, width: 200, height: 160 }
const OPAQUE = 200
/** Levels of 0 to 255 a working fill stays within around its area; noise is far past it. */
const KEPT_DIFFERENCE_LIMIT = 30
const RGBA = 4
const GRASS = { r: 70, g: 140, b: 60 }

const device =
  ONNX_DEVICES.find(
    (candidate) => candidate === process.env.LEMONIFY_ONNX_DEVICE,
  ) ?? 'cpu'

/** A sky over a lawn. */
const SCENE = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b9be0"/><stop offset="1" stop-color="#cfe6fa"/></linearGradient></defs><rect width="${WIDTH}" height="${HEIGHT}" fill="url(#s)"/><rect y="${HEIGHT * 0.45}" width="${WIDTH}" height="${HEIGHT * 0.55}" fill="rgb(${GRASS.r},${GRASS.g},${GRASS.b})"/></svg>`

/**
 * Kandinsky 2.2 inpaint itself (AI tools decisions 99 to 106), on the CPU so
 * it runs on any machine, or on the GPU with LEMONIFY_ONNX_DEVICE=webgpu. The
 * model is downloaded into ${ONNX_MODELS_ROOT} the first time, as the app
 * does; on the CPU the UNet's 50 steps take several minutes.
 */
describe('generative fill with Kandinsky 2.2', () => {
  const model = defaultGenerativeFillModel()
  const engine = new GenerativeFillEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })
  let root = ''
  let input = ''

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'kandinsky-'))
    input = path.join(root, 'scene.png')
    await sharp(Buffer.from(SCENE)).ensureAlpha().png().toFile(input)
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    "tokenizes as the Hugging Face library does with the prior's own tokenizer",
    async () => {
      const files = await installGenerativeFillModel(
        path.resolve(ONNX_MODELS_ROOT),
        model,
      )
      const tokenizer = ClipTokenizer.fromFiles(
        await readFile(files.vocab, 'utf8'),
        await readFile(files.merges, 'utf8'),
        model.tokenizer.length,
      )
      for (const { text, ids, mask } of fixture.cases) {
        const encoded = tokenizer.encode(text)
        expect([...encoded.ids], text).toEqual(ids)
        expect([...encoded.mask], text).toEqual(mask)
      }
    },
    LOAD_AND_RUN_MS,
  )

  it(
    'paints what the prompt describes into the area, and only there',
    async () => {
      const greys = new Uint8Array(BOX.width * BOX.height).fill(255)
      const output = path.join(root, 'fill.png')
      const [result] = await engine.run(
        {
          tool: AiToolId.GenerativeFill,
          settings: {
            model: model.name,
            area: {
              ...BOX,
              png: await storedAreaPng(greys, BOX.width, BOX.height),
            },
            prompt: 'a red brick wall',
            seed: 42,
          },
          requests: [{ id: 'scene', input, output }],
        },
        () => {},
      ).result
      expect(result?.width).toBe(result?.height)
      const { data, info } = await sharp(output)
        .raw()
        .toBuffer({ resolveWithObject: true })
      let opaque = 0
      let unlikeGrass = 0
      for (let index = 0; index < info.width * info.height; index += 1) {
        const at = index * RGBA
        if ((data[at + 3] ?? 0) < OPAQUE) continue
        opaque += 1
        const distance = Math.hypot(
          (data[at] ?? 0) - GRASS.r,
          (data[at + 1] ?? 0) - GRASS.g,
          (data[at + 2] ?? 0) - GRASS.b,
        )
        if (distance > 60) unlikeGrass += 1
      }
      expect(opaque).toBe(BOX.width * BOX.height)
      expect(unlikeGrass / opaque).toBeGreaterThan(0.5)
      const picture = await sharp(input)
        .extract(inpaintCrop(BOX, { width: WIDTH, height: HEIGHT }, model.crop))
        .raw()
        .toBuffer()
      expect(keptDifference(picture, data)).toBeLessThan(KEPT_DIFFERENCE_LIMIT)
    },
    LOAD_AND_RUN_MS,
  )
})
