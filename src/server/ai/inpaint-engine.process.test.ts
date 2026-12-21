// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { defaultInpaintModel } from '@/lib/ai/inpaint-catalogue'
import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'

import { ONNX_DEVICES } from '../config/config.ts'
import { InpaintEngine } from './inpaint-engine.ts'
import { storedAreaPng } from './stored-area.ts'

const WIDTH = 900
const HEIGHT = 600
const LOAD_AND_RUN_MS = 300_000
const DISC = { x: 450, y: 300, radius: 90 }
const MARGIN = 12
const OPAQUE = 200
const RGBA = 4

const device =
  ONNX_DEVICES.find(
    (candidate) => candidate === process.env.LEMONIFY_ONNX_DEVICE,
  ) ?? 'cpu'

/** A red disc on a green to sand gradient. */
const SCENE = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><defs><linearGradient id="g"><stop offset="0" stop-color="#6a8"/><stop offset="1" stop-color="#ca7"/></linearGradient></defs><rect width="${WIDTH}" height="${HEIGHT}" fill="url(#g)"/><circle cx="${DISC.x}" cy="${DISC.y}" r="${DISC.radius}" fill="#d23"/></svg>`

function isRed(r: number, g: number, b: number): boolean {
  return r > 150 && g < 90 && b < 90
}

/**
 * LaMa itself (AI tools decision 16), on the CPU so it runs on any machine,
 * or on the GPU with LEMONIFY_ONNX_DEVICE=webgpu. The model is downloaded
 * into ${ONNX_MODELS_ROOT} the first time, as the app does.
 */
describe('Object removal with LaMa', () => {
  let root = ''
  let input = ''
  const engine = new InpaintEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'lama-'))
    input = path.join(root, 'scene.png')
    await sharp(Buffer.from(SCENE)).ensureAlpha().png().toFile(input)
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    'fills the painted red disc with the background around it',
    async () => {
      const side = (DISC.radius + MARGIN) * 2
      const box = {
        left: DISC.x - DISC.radius - MARGIN,
        top: DISC.y - DISC.radius - MARGIN,
        width: side,
        height: side,
      }
      const greys = new Uint8Array(side * side)
      for (let y = 0; y < side; y += 1)
        for (let x = 0; x < side; x += 1)
          if (
            Math.hypot(x + 0.5 - side / 2, y + 0.5 - side / 2) <=
            DISC.radius + MARGIN
          )
            greys[y * side + x] = 255
      const output = path.join(root, 'fill.png')
      await engine.run(
        {
          tool: AiToolId.ObjectRemoval,
          settings: {
            model: defaultInpaintModel(AiToolId.ObjectRemoval).name,
            area: { ...box, png: await storedAreaPng(greys, side, side) },
          },
          requests: [{ id: 'scene', input, output }],
        },
        () => {},
      ).result
      const { data, info } = await sharp(output)
        .raw()
        .toBuffer({ resolveWithObject: true })
      let opaque = 0
      let red = 0
      for (let index = 0; index < info.width * info.height; index += 1) {
        const at = index * RGBA
        if ((data[at + 3] ?? 0) < OPAQUE) continue
        opaque += 1
        if (isRed(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0)) red += 1
      }
      expect(opaque).toBeGreaterThan(Math.PI * DISC.radius * DISC.radius)
      expect(red / opaque).toBeLessThan(0.01)
    },
    LOAD_AND_RUN_MS,
  )
})
