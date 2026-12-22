// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { BpeTokenizer } from '@/lib/ai/bpe-tokenizer'
import { ONNX_MODELS_ROOT, installSearchModel } from '@/lib/ai/onnx-models'
import { defaultSearchModel } from '@/lib/ai/search-catalogue'

import { OnnxSearchEngine } from './search-engine.ts'
import fixture from './siglip-tokenizer.fixture.json' with { type: 'json' }

const LOAD_AND_RUN_MS = 900_000
const SIZE = 256
const SQUARE = 32

function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0
  for (const [index, value] of a.entries()) sum += value * (b[index] ?? 0)
  return sum
}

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
 * SigLIP 2 itself on the CPU (AI tools decisions 77 and 78), downloaded into
 * ${ONNX_MODELS_ROOT} the first time, as the app does: the tokenizer gives the
 * ids the Hugging Face library gives, and each text finds its own picture.
 */
describe('search by meaning with SigLIP 2', () => {
  const model = defaultSearchModel()
  const engine = new OnnxSearchEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    threads: 4,
  })
  let directory = ''

  beforeAll(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'search-process-'))
    await sharp({
      create: { width: SIZE, height: SIZE, channels: 3, background: '#d01010' },
    })
      .png()
      .toFile(path.join(directory, 'red.png'))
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
    'tokenizes as the Hugging Face tokenizers library does',
    async () => {
      const files = await installSearchModel(
        path.resolve(ONNX_MODELS_ROOT),
        model,
      )
      const tokenizer = BpeTokenizer.fromJson(
        JSON.parse(await readFile(files.tokenizer, 'utf8')),
      )
      for (const { text, ids } of fixture.cases)
        expect([...tokenizer.encode(text.toLowerCase())], text).toEqual(ids)
    },
    LOAD_AND_RUN_MS,
  )

  it(
    'finds each picture by the text that describes it',
    async () => {
      const red = await engine.picture(path.join(directory, 'red.png'))
      const checks = await engine.picture(path.join(directory, 'checks.png'))
      const redText = await engine.text('A plain red square')
      const checksText = await engine.text(
        'a black and white checkerboard pattern',
      )
      expect(red).toHaveLength(model.dimensions)
      expect(dot(redText, red)).toBeGreaterThan(dot(redText, checks))
      expect(dot(checksText, checks)).toBeGreaterThan(dot(checksText, red))
      expect(dot(red, red)).toBeCloseTo(1, 5)
    },
    LOAD_AND_RUN_MS,
  )
})
