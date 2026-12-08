// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { defaultOnnxModel } from '@/lib/ai/onnx-catalogue'
import { ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'

import { OnnxEngine } from './onnx-engine.ts'

const SIZE = 512
const LOAD_AND_RUN_MS = 300_000

/**
 * BiRefNet lite itself, on the CPU so it runs on any machine; the GPU run is
 * the same code with LEMONIFY_ONNX_DEVICE=webgpu. The model is downloaded
 * into ${ONNX_MODELS_ROOT} the first time, as the app does.
 */
describe('Remove background with BiRefNet lite', () => {
  let root = ''
  const engine = new OnnxEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device: 'cpu',
  })

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'birefnet-'))
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    'selects a red disc and leaves the grey around it out',
    async () => {
      const input = path.join(root, 'disc.png')
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="#8a9bb0"/><circle cx="256" cy="280" r="150" fill="#d22"/></svg>`
      await sharp(Buffer.from(svg)).png().toFile(input)
      const output = path.join(root, 'matte.png')
      const done = await engine.run(
        {
          tool: AiToolId.RemoveBackground,
          settings: { model: defaultOnnxModel(AiToolId.RemoveBackground).name },
          requests: [{ id: 'disc', input, output }],
        },
        () => {},
      ).result
      expect(done).toEqual([{ id: 'disc', width: SIZE, height: SIZE }])
      const { data } = await sharp(output)
        .extractChannel(0)
        .raw()
        .toBuffer({ resolveWithObject: true })
      expect(data[280 * SIZE + 256]).toBeGreaterThan(200)
      expect(data[10 * SIZE + 10]).toBeLessThan(30)
    },
    LOAD_AND_RUN_MS,
  )
})
