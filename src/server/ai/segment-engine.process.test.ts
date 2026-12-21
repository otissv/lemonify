// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import type { ClickSelectSettings } from '@/features/ai/ai-tools'
import { defaultSegmentModel } from '@/lib/ai/segment-catalogue'
import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'

import { ONNX_DEVICES } from '../config/config.ts'
import { SegmentEngine } from './segment-engine.ts'

const WIDTH = 900
const HEIGHT = 600
const LOAD_AND_RUN_MS = 300_000
const SELECTED = 200
const LEFT_OUT = 55

const device =
  ONNX_DEVICES.find(
    (candidate) => candidate === process.env.LEMONIFY_ONNX_DEVICE,
  ) ?? 'cpu'

/** A red ring around a yellow disc, overlapping a blue rectangle, on a green to sand gradient. */
const SCENE = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><defs><linearGradient id="g"><stop offset="0" stop-color="#6a8"/><stop offset="1" stop-color="#ca7"/></linearGradient></defs><rect width="${WIDTH}" height="${HEIGHT}" fill="url(#g)"/><rect x="420" y="150" width="380" height="300" fill="#2f4fb0"/><circle cx="380" cy="300" r="170" fill="#d23"/><circle cx="380" cy="300" r="40" fill="#fd3"/></svg>`

/**
 * SAM 2.1 tiny itself (AI tools decision 12), on the CPU so it runs on any
 * machine, or on the GPU with LEMONIFY_ONNX_DEVICE=webgpu. The model is
 * downloaded into ${ONNX_MODELS_ROOT} the first time, as the app does.
 */
describe('Click to select with SAM 2.1 tiny', () => {
  let root = ''
  let input = ''
  const engine = new SegmentEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })
  const model = defaultSegmentModel(AiToolId.ClickSelect).name

  async function select(
    prompt: ClickSelectSettings['prompt'],
  ): Promise<Buffer> {
    const output = path.join(root, 'mask.png')
    await engine.run(
      {
        tool: AiToolId.ClickSelect,
        settings: { model, prompt },
        requests: [{ id: 'scene', input, output }],
      },
      () => {},
    ).result
    return (
      await sharp(output)
        .extractChannel(0)
        .raw()
        .toBuffer({ resolveWithObject: true })
    ).data
  }

  function at(greys: Buffer, x: number, y: number): number {
    return greys[y * WIDTH + x] ?? 0
  }

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sam2-'))
    input = path.join(root, 'scene.png')
    await sharp(Buffer.from(SCENE)).png().toFile(input)
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    'selects the red ring from one click and leaves the rectangle and background out',
    async () => {
      const greys = await select({
        points: [{ x: 250, y: 300, include: true }],
      })
      expect(at(greys, 250, 300)).toBeGreaterThan(SELECTED)
      expect(at(greys, 700, 300)).toBeLessThan(LEFT_OUT)
      expect(at(greys, 40, 40)).toBeLessThan(LEFT_OUT)
    },
    LOAD_AND_RUN_MS,
  )

  it(
    'leaves the yellow disc out when it is clicked with Alt',
    async () => {
      const greys = await select({
        points: [
          { x: 250, y: 300, include: true },
          { x: 380, y: 300, include: false },
        ],
      })
      expect(at(greys, 250, 300)).toBeGreaterThan(SELECTED)
      expect(at(greys, 380, 300)).toBeLessThan(LEFT_OUT)
    },
    LOAD_AND_RUN_MS,
  )

  it(
    'selects what a box is dragged around',
    async () => {
      const greys = await select({
        points: [],
        box: { left: 420, top: 150, width: 380, height: 300 },
      })
      expect(at(greys, 700, 300)).toBeGreaterThan(SELECTED)
      expect(at(greys, 40, 40)).toBeLessThan(LEFT_OUT)
    },
    LOAD_AND_RUN_MS,
  )
})
