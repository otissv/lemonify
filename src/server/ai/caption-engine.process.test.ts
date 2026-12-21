// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { ByteLevelDecoder } from '@/lib/ai/byte-level-decoder'
import { defaultCaptionModel } from '@/lib/ai/caption-catalogue'
import { ONNX_MODELS_ROOT, installCaptionModel } from '@/lib/ai/onnx-models'

import { OnnxCaptionEngine } from './caption-engine.ts'

const LOAD_AND_RUN_MS = 900_000
const SIZE = 384
const SQUARE = 48

function checkerboard(): Buffer {
  const pixels = Buffer.alloc(SIZE * SIZE * 3)
  for (let y = 0; y < SIZE; y += 1)
    for (let x = 0; x < SIZE; x += 1) {
      const white = (Math.floor(x / SQUARE) + Math.floor(y / SQUARE)) % 2 === 0
      pixels.fill(white ? 255 : 0, (y * SIZE + x) * 3, (y * SIZE + x) * 3 + 3)
    }
  return pixels
}

/**
 * Florence-2 base itself on the CPU (AI tools decisions 85 to 87),
 * downloaded into ${ONNX_MODELS_ROOT} the first time, as the app does: the
 * pinned prompt ids are the prompt's words, and a caption names what the
 * picture shows in one sentence.
 */
describe('captions with Florence-2 base', () => {
  const model = defaultCaptionModel()
  const engine = new OnnxCaptionEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    threads: 4,
  })
  let directory = ''

  beforeAll(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'caption-process-'))
    await sharp(checkerboard(), {
      raw: { width: SIZE, height: SIZE, channels: 3 },
    })
      .png()
      .toFile(path.join(directory, 'checks.png'))
  }, LOAD_AND_RUN_MS)

  afterAll(async () => {
    await engine.close()
    await rm(directory, { recursive: true, force: true })
  })

  it(
    "pins the prompt's own ids",
    async () => {
      const files = await installCaptionModel(
        path.resolve(ONNX_MODELS_ROOT),
        model,
      )
      const decoder = ByteLevelDecoder.fromJson(
        JSON.parse(await readFile(files.tokenizer, 'utf8')),
      )
      expect(decoder.decode(model.prompt.ids)).toBe(model.prompt.text)
    },
    LOAD_AND_RUN_MS,
  )

  it(
    'writes one sentence naming what the picture shows',
    async () => {
      const caption = await engine.caption(path.join(directory, 'checks.png'))
      expect(caption).toMatch(/black and white|checker/i)
      expect(caption.split(/[.!?]\s/)).toHaveLength(1)
      expect(caption.length).toBeLessThan(200)
    },
    LOAD_AND_RUN_MS,
  )
})
