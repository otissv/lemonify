// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { OnnxRunsOn, defaultOnnxModel } from '@/lib/ai/onnx-catalogue'
import { matteFromOutput, modelInput, modelSize } from '@/lib/ai/matte'
import { installOnnxModel, ONNX_MODELS_ROOT } from '@/lib/ai/onnx-models'
import {
  WEBGPU_MAX_SPLIT_OUTPUTS,
  narrowWideSplits,
  onnxGraphNodes,
} from '@/lib/ai/onnx-graph'

import { ONNX_DEVICES } from '../config/config.ts'
import { OnnxEngine } from './onnx-engine.ts'

const SIZE = 512
const LOAD_AND_RUN_MS = 300_000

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
          settings: {
            model: defaultOnnxModel(
              AiToolId.RemoveBackground,
              OnnxRunsOn.Server,
            ).name,
          },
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

  it('narrows every Split of the model that writes more parts than one WebGPU shader can', async () => {
    const model = defaultOnnxModel(AiToolId.RemoveBackground, OnnxRunsOn.Server)
    const file = await installOnnxModel(path.resolve(ONNX_MODELS_ROOT), model)
    const bytes = new Uint8Array(await readFile(file))
    const wide = onnxGraphNodes(bytes).filter(
      (node) => node.op === 'Split' && node.outputs > WEBGPU_MAX_SPLIT_OUTPUTS,
    )
    expect(wide.length).toBeGreaterThan(0)
    const narrowed = onnxGraphNodes(
      narrowWideSplits(bytes, WEBGPU_MAX_SPLIT_OUTPUTS),
    ).filter(
      (node) => node.op === 'Split' && node.outputs > WEBGPU_MAX_SPLIT_OUTPUTS,
    )
    expect(narrowed).toEqual([])
  })
})

describe('Remove background with ISNet general-use, as the browser runs it (decision 11)', () => {
  it(
    "selects a red disc and leaves the grey around it out, with the browser's pixel work",
    async () => {
      const model = defaultOnnxModel(
        AiToolId.RemoveBackground,
        OnnxRunsOn.Browser,
      )
      const file = await installOnnxModel(path.resolve(ONNX_MODELS_ROOT), model)
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="#8a9bb0"/><circle cx="256" cy="280" r="150" fill="#d22"/></svg>`
      const { data, info } = await sharp(Buffer.from(svg))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
      const pixels = new Uint8Array(
        data.buffer,
        data.byteOffset,
        data.byteLength,
      )
      process.env.ORT_DISABLE_TELEMETRY = '1'
      const ort = await import('onnxruntime-node')
      const session = await ort.InferenceSession.create(file)
      try {
        const input = new ort.Tensor(
          'float32',
          modelInput(pixels, info.width, info.height, model),
          [
            1,
            3,
            modelSize(model, info.width, info.height).height,
            modelSize(model, info.width, info.height).width,
          ],
        )
        const outputs = await session.run({ [model.input.name]: input })
        const output = outputs[model.output.name]?.data
        if (!(output instanceof Float32Array))
          throw new Error('ISNet gave no matte.')
        const greys = matteFromOutput(
          output,
          model,
          pixels,
          info.width,
          info.height,
        )
        expect(greys[280 * SIZE + 256]).toBeGreaterThan(200)
        expect(greys[10 * SIZE + 10]).toBeLessThan(30)
      } finally {
        await session.release()
      }
    },
    LOAD_AND_RUN_MS,
  )
})

/** A box standing on a lined field that runs to the horizon, under a sky: the field nears towards the bottom, and the box is nearest. */
function fieldScene(width: number, height: number): string {
  const horizon = Math.round(height * 0.43)
  const ground = height - horizon
  const across: string[] = []
  for (let line = 1; line <= 12; line += 1) {
    const y = (horizon + ground * (line / 12) ** 2).toFixed(1)
    across.push(
      `<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="#3d5222" stroke-width="${(1 + line * 0.6).toFixed(1)}"/>`,
    )
  }
  const away: string[] = []
  for (let line = 0; line <= 12; line += 1)
    away.push(
      `<line x1="${width / 2}" y1="${horizon}" x2="${(line * width) / 12}" y2="${height}" stroke="#3d5222" stroke-width="2"/>`,
    )
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b8fd6"/><stop offset="1" stop-color="#cfe2f5"/></linearGradient><linearGradient id="ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8c9a6a"/><stop offset="1" stop-color="#4f6a2c"/></linearGradient></defs><rect width="${width}" height="${horizon}" fill="url(#sky)"/><rect y="${horizon}" width="${width}" height="${ground}" fill="url(#ground)"/>${across.join('')}${away.join('')}<rect x="${width * 0.39}" y="${height * 0.59}" width="${width * 0.22}" height="${height * 0.35}" fill="#b33a2a"/></svg>`
}

/**
 * Depth Anything V2 Small itself (AI tools decisions 21 to 24), on the CPU,
 * or on the GPU with LEMONIFY_ONNX_DEVICE=webgpu.
 */
describe('Depth map with Depth Anything V2 Small', () => {
  const WIDTH = 768
  const HEIGHT = 512
  let root = ''
  const engine = new OnnxEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'depth-'))
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    'makes the sky farthest, the field nearer towards the bottom and the box standing on it nearest',
    async () => {
      const input = path.join(root, 'field.png')
      await sharp(Buffer.from(fieldScene(WIDTH, HEIGHT)))
        .png()
        .toFile(input)
      const output = path.join(root, 'depth.png')
      await engine.run(
        {
          tool: AiToolId.DepthMap,
          settings: {
            model: defaultOnnxModel(AiToolId.DepthMap, OnnxRunsOn.Server).name,
          },
          requests: [{ id: 'field', input, output }],
        },
        () => {},
      ).result
      const { data, info } = await sharp(output)
        .extractChannel(0)
        .raw()
        .toBuffer({ resolveWithObject: true })
      expect([info.width, info.height]).toEqual([WIDTH, HEIGHT])
      const at = (x: number, y: number): number =>
        data[Math.floor(y * HEIGHT) * WIDTH + Math.floor(x * WIDTH)] ?? 0
      const sky = at(0.5, 0.1)
      const farField = at(0.1, 0.46)
      const nearField = at(0.1, 0.95)
      const box = at(0.5, 0.75)
      expect(sky).toBeLessThan(30)
      expect(nearField - farField).toBeGreaterThan(100)
      expect(box).toBeGreaterThan(200)
    },
    LOAD_AND_RUN_MS,
  )
})
