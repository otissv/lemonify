// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'

import { OnnxTextReadingEngine } from './text-reading-engine.ts'

const LOAD_AND_RUN_MS = 600_000
const SIGN = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="240">
  <rect width="640" height="240" fill="#ffffff"/>
  <text x="40" y="90" font-family="DejaVu Sans, sans-serif" font-size="44" fill="#000000">Café crème 3,20</text>
  <text x="40" y="180" font-family="DejaVu Sans, sans-serif" font-size="44" fill="#000000">Straße geöffnet</text>
</svg>`

/**
 * PaddleOCR's text finder and Latin reader themselves on the CPU (AI tools
 * decisions 92 to 94), downloaded into ${ONNX_MODELS_ROOT} the first time, as
 * the app does: both lines are read, accents included, top line first.
 */
describe('text reading with PaddleOCR', () => {
  const engine = new OnnxTextReadingEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    threads: 4,
  })
  let directory = ''

  beforeAll(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'text-reading-process-'))
    await sharp(Buffer.from(SIGN))
      .png()
      .toFile(path.join(directory, 'sign.png'))
  }, LOAD_AND_RUN_MS)

  afterAll(async () => {
    await engine.close()
    await rm(directory, { recursive: true, force: true })
  })

  it(
    'reads every line of a picture in reading order',
    async () => {
      const text = await engine.read(path.join(directory, 'sign.png'), 'latin')
      expect(text).toBe('Café crème 3,20\nStraße geöffnet')
    },
    LOAD_AND_RUN_MS,
  )

  it(
    'reads nothing in a picture with no text',
    async () => {
      const blank = path.join(directory, 'blank.png')
      await sharp({
        create: { width: 320, height: 200, channels: 3, background: '#3366aa' },
      })
        .png()
        .toFile(blank)
      await expect(engine.read(blank, 'latin')).resolves.toBe('')
    },
    LOAD_AND_RUN_MS,
  )
})
