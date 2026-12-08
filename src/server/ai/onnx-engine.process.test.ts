// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { defaultOnnxModel } from '@/lib/ai/onnx-catalogue'
import { installOnnxModel, ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'
import { onnxGraphNodes } from '@/test/onnx-graph'

import { ONNX_DEVICES } from '../config/config.ts'
import { OnnxEngine } from './onnx-engine.ts'

const SIZE = 512
const LOAD_AND_RUN_MS = 300_000
/** WebGPU's storage buffers per shader; ONNX Runtime for Node cannot be given more (its binding applies the setting after it creates the provider). */
const WEBGPU_STORAGE_BUFFERS = 16
/** A Split reads one tensor and writes each part to its own buffer. */
const SPLIT_INPUT_BUFFERS = 1

const device =
  ONNX_DEVICES.find(
    (candidate) => candidate === process.env.LEMONIFY_ONNX_DEVICE,
  ) ?? 'cpu'

/**
 * BiRefNet lite itself, on the CPU so it runs on any machine, or on the GPU
 * with LEMONIFY_ONNX_DEVICE=webgpu. The model is downloaded
 * into ${ONNX_MODELS_ROOT} the first time, as the app does.
 */
describe('Remove background with BiRefNet lite', () => {
  let root = ''
  const engine = new OnnxEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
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

  it('runs on the CPU every node of the model that needs more storage buffers than WebGPU allows', async () => {
    const model = defaultOnnxModel(AiToolId.RemoveBackground)
    const file = await installOnnxModel(path.resolve(ONNX_MODELS_ROOT), model)
    const tooWide: string[] = []
    for (const node of onnxGraphNodes(new Uint8Array(await readFile(file))))
      if (
        node.op === 'Split' &&
        SPLIT_INPUT_BUFFERS + node.outputs > WEBGPU_STORAGE_BUFFERS
      )
        tooWide.push(node.name)
    expect(tooWide.length).toBeGreaterThan(0)
    expect([...model.cpuNodes].sort()).toEqual(tooWide.sort())
  })
})
