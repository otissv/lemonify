// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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
import { EngineTargetKind, SharpImageEngine } from '../tools/image-engine.ts'
import { OnnxEngine } from './onnx-engine.ts'
import { subjectBox } from '@/lib/images/subject-crop'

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
      if (model.kind !== 'matte')
        throw new Error('Remove background has no matte model.')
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

/**
 * Sky-Segmentation itself (AI tools decisions 31 to 34), on the CPU, or on
 * the GPU with LEMONIFY_ONNX_DEVICE=webgpu: on the field scene, the sky is
 * selected and the field and the box are not.
 */
describe('Sky selection with Sky-Segmentation', () => {
  const WIDTH = 768
  const HEIGHT = 512
  let root = ''
  const engine = new OnnxEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'sky-'))
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    'selects the sky and leaves the field and the box standing on it out',
    async () => {
      const input = path.join(root, 'field.png')
      await sharp(Buffer.from(fieldScene(WIDTH, HEIGHT)))
        .png()
        .toFile(input)
      const output = path.join(root, 'sky.png')
      await engine.run(
        {
          tool: AiToolId.SkySelection,
          settings: {
            model: defaultOnnxModel(AiToolId.SkySelection, OnnxRunsOn.Server)
              .name,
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
      expect(at(0.5, 0.1)).toBeGreaterThan(200)
      expect(at(0.1, 0.1)).toBeGreaterThan(200)
      expect(at(0.1, 0.9)).toBeLessThan(30)
      expect(at(0.5, 0.75)).toBeLessThan(30)
      const licence = path.join(
        path.resolve(ONNX_MODELS_ROOT),
        'sky-segmentation',
        'LICENSE',
      )
      expect(await readFile(licence, 'utf8')).toContain(
        'Copyright (c) 2021 xiongzhu666',
      )
    },
    LOAD_AND_RUN_MS,
  )
})

/** YuNet's own example photo of a crowd taking a selfie, from its pinned commit (MIT). */
const CROWD =
  'https://huggingface.co/opencv/face_detection_yunet/resolve/3cc26e7f1014a5ee5d74a42acee58bafc9d0a310/example_outputs/largest_selfie.jpg'

/** Where the three people at the front of the crowd photo stand, as shares of its width and height. */
const FRONT: ReadonlyArray<readonly [number, number]> = [
  [0.6, 0.85],
  [0.73, 0.85],
  [0.45, 0.92],
]
/** Where the crowd behind them stands. */
const CROWD_BEHIND: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0.25],
  [0.2, 0.5],
  [0.85, 0.4],
]

/**
 * BiRefNet portrait itself (AI tools decisions 46 to 48), on the CPU, or on
 * the GPU with LEMONIFY_ONNX_DEVICE=webgpu: on a photo of a crowd, the
 * people are selected and the sky above them is not.
 */
describe('Person selection with BiRefNet portrait', () => {
  let root = ''
  const engine = new OnnxEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'person-'))
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    'selects the people in front of a crowd, not the crowd behind them, at the size of the photo, with its licence kept beside the model',
    async () => {
      const response = await fetch(CROWD)
      if (!response.ok)
        throw new Error(
          `The test photo could not be downloaded (${response.status}).`,
        )
      const input = path.join(root, 'crowd.jpg')
      await writeFile(input, new Uint8Array(await response.arrayBuffer()))
      const { width = 0, height = 0 } = await sharp(input).metadata()
      const output = path.join(root, 'people.png')
      const done = await engine.run(
        {
          tool: AiToolId.PersonSelection,
          settings: {
            model: defaultOnnxModel(AiToolId.PersonSelection, OnnxRunsOn.Server)
              .name,
          },
          requests: [{ id: 'crowd', input, output }],
        },
        () => {},
      ).result
      expect(done).toEqual([{ id: 'crowd', width, height }])
      const { data } = await sharp(output)
        .extractChannel(0)
        .raw()
        .toBuffer({ resolveWithObject: true })
      let selected = 0
      for (const grey of data) if (grey > 127) selected += 1
      const share = selected / data.length
      expect(share).toBeGreaterThan(0.08)
      expect(share).toBeLessThan(0.3)
      const at = (x: number, y: number): number =>
        data[Math.floor(y * height) * width + Math.floor(x * width)] ?? 0
      for (const [x, y] of FRONT) expect(at(x, y)).toBeGreaterThan(200)
      for (const [x, y] of CROWD_BEHIND) expect(at(x, y)).toBeLessThan(50)
      const licence = path.join(
        path.resolve(ONNX_MODELS_ROOT),
        'birefnet-portrait',
        'LICENSE',
      )
      expect(await readFile(licence, 'utf8')).toContain('MIT License')
    },
    LOAD_AND_RUN_MS,
  )
})

/**
 * YuNet itself, on the CPU or on the GPU with LEMONIFY_ONNX_DEVICE=webgpu:
 * on a photo of a crowd, every face at the front is covered and the faces at
 * the back are found in the tiles, while the sky, the building and the
 * clothes stay black. The model is downloaded the first time.
 */
describe('Face selection with YuNet (AI tools decisions 50 to 53)', () => {
  let root = ''
  const engine = new OnnxEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'face-selection-'))
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    'covers the faces of a crowd, the small ones at the back too, and leaves the rest black, with its licence kept beside the model',
    async () => {
      const response = await fetch(CROWD)
      if (!response.ok)
        throw new Error(
          `The test photo could not be downloaded (${response.status}).`,
        )
      const input = path.join(root, 'crowd.jpg')
      await writeFile(input, new Uint8Array(await response.arrayBuffer()))
      const { width = 0, height = 0 } = await sharp(input).metadata()
      const output = path.join(root, 'faces.png')
      const done = await engine.run(
        {
          tool: AiToolId.FaceSelection,
          settings: {
            model: defaultOnnxModel(AiToolId.FaceSelection, OnnxRunsOn.Server)
              .name,
          },
          requests: [{ id: 'crowd', input, output }],
        },
        () => {},
      ).result
      expect(done).toEqual([{ id: 'crowd', width, height }])
      const { data } = await sharp(output)
        .extractChannel(0)
        .raw()
        .toBuffer({ resolveWithObject: true })
      const at = (x: number, y: number): number =>
        data[Math.floor(y * height) * width + Math.floor(x * width)] ?? 0
      for (const [x, y] of FRONT_FACES) expect(at(x, y)).toBe(255)
      for (const [x, y] of NO_FACE) expect(at(x, y)).toBe(0)
      expect(whiteAreas(data, width, height)).toBeGreaterThan(250)
      const licence = path.join(
        path.resolve(ONNX_MODELS_ROOT),
        'yunet',
        'LICENSE',
      )
      expect(await readFile(licence, 'utf8')).toContain('MIT License')
    },
    LOAD_AND_RUN_MS,
  )
})

/** Where the faces at the front of the crowd photo are, as shares of its width and height. */
const FRONT_FACES: ReadonlyArray<readonly [number, number]> = [
  [0.589, 0.84],
  [0.731, 0.74],
  [0.66, 0.72],
  [0.445, 0.74],
]
/** Where the crowd photo has no face: the sky, the building and the clothes at the front. */
const NO_FACE: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0.05],
  [0.1, 0.05],
  [0.6, 0.95],
  [0.95, 0.95],
]

/** How many separate white areas a plane has; searching the whole picture alone finds 64 faces in the crowd photo, its tiles about 450. */
function whiteAreas(data: Buffer, width: number, height: number): number {
  const seen = new Uint8Array(width * height)
  const stack: number[] = []
  let areas = 0
  for (let start = 0; start < width * height; start += 1) {
    if (seen[start] === 1 || (data[start] ?? 0) <= 127) continue
    areas += 1
    seen[start] = 1
    stack.push(start)
    while (stack.length > 0) {
      const at = stack.pop() ?? 0
      const x = at % width
      const next = [
        x > 0 ? at - 1 : -1,
        x < width - 1 ? at + 1 : -1,
        at - width,
        at + width,
      ]
      for (const near of next) {
        if (near < 0 || near >= width * height) continue
        if (seen[near] === 1 || (data[near] ?? 0) <= 127) continue
        seen[near] = 1
        stack.push(near)
      }
    }
  }
  return areas
}

/** How much the pixels of a patch vary, as their spread around its mean, in the first channel. */
function spread(
  data: Buffer,
  width: number,
  box: { left: number; top: number; size: number },
): number {
  const values: number[] = []
  for (let y = box.top; y < box.top + box.size; y += 1)
    for (let x = box.left; x < box.left + box.size; x += 1)
      values.push(data[(y * width + x) * 4] ?? 0)
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length
  return Math.sqrt(variance)
}

/**
 * Portrait focus (AI tools decisions 25 and 26) with the real depth: the
 * picture is blurred by the depth Depth Anything V2 Small gives it, focused
 * on what is nearest, so the lines of the far field soften and those of the
 * near field stay as they were.
 */
describe('Portrait focus with the depth of Depth Anything V2 Small', () => {
  const WIDTH = 768
  const HEIGHT = 512
  let root = ''
  const engine = new OnnxEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'portrait-focus-'))
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    'blurs the far field and keeps the near field sharp',
    async () => {
      const input = path.join(root, 'field.png')
      await sharp(Buffer.from(fieldScene(WIDTH, HEIGHT)))
        .png()
        .toFile(input)
      const depth = path.join(root, 'depth.png')
      await engine.run(
        {
          tool: AiToolId.DepthMap,
          settings: {
            model: defaultOnnxModel(AiToolId.DepthMap, OnnxRunsOn.Server).name,
          },
          requests: [{ id: 'field', input, output: depth }],
        },
        () => {},
      ).result
      const output = path.join(root, 'focused.png')
      await new SharpImageEngine().render({
        input: { kind: 'file', path: input },
        steps: [
          {
            kind: 'depth-blur',
            depth,
            settings: { focus: 1, strength: 100, depthOfField: 0.3 },
          },
        ],
        target: { kind: EngineTargetKind.Intermediate },
        output,
      })
      const read = (file: string) => sharp(file).ensureAlpha().raw().toBuffer()
      const [before, after] = await Promise.all([read(input), read(output)])
      const far = { left: 40, top: Math.round(HEIGHT * 0.45), size: 24 }
      const near = { left: 40, top: Math.round(HEIGHT * 0.9), size: 24 }
      expect(spread(after, WIDTH, far)).toBeLessThan(
        spread(before, WIDTH, far) * 0.6,
      )
      expect(spread(after, WIDTH, near)).toBeGreaterThan(
        spread(before, WIDTH, near) * 0.9,
      )
    },
    LOAD_AND_RUN_MS,
  )
})

/**
 * U²-Net itself, as a Subject (AI) resize runs it (AI tools decisions 55, 57
 * and 59): its matte of a picture with its subject far from the middle, then
 * the crop the resize makes by it.
 */
describe('Smart crop with U²-Net', () => {
  let root = ''
  const engine = new OnnxEngine({
    modelsRoot: path.resolve(ONNX_MODELS_ROOT),
    device,
  })

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'u2net-'))
  })

  afterAll(async () => {
    await engine.close()
    await rm(root, { recursive: true, force: true })
  })

  it(
    'finds a red disc near the right edge, and a square crop then keeps all of it, with its licence kept beside the model',
    async () => {
      const width = 1024
      const height = 512
      const input = path.join(root, 'disc.png')
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#8a9bb0"/><circle cx="860" cy="256" r="110" fill="#d22"/></svg>`
      await sharp(Buffer.from(svg)).png().toFile(input)
      const matte = path.join(root, 'matte.png')
      const done = await engine.run(
        {
          tool: AiToolId.Saliency,
          settings: {
            model: defaultOnnxModel(AiToolId.Saliency, OnnxRunsOn.Server).name,
          },
          requests: [{ id: 'disc', input, output: matte }],
        },
        () => {},
      ).result
      expect(done).toEqual([{ id: 'disc', width, height }])
      const greys = await sharp(matte).extractChannel(0).raw().toBuffer()
      const box = subjectBox(new Uint8Array(greys), width, height)
      expect(box).toBeDefined()
      if (box === undefined) return
      expect(box.left).toBeGreaterThan(700)
      expect(box.left + box.width).toBeGreaterThan(940)
      expect(box.top + box.height / 2).toBeCloseTo(256, -2)

      const cropped = path.join(root, 'cropped.png')
      await new SharpImageEngine().render({
        input: { kind: 'file', path: input },
        steps: [
          {
            kind: 'subject-resize',
            options: { width: 256, height: 256 },
            matte,
          },
        ],
        target: { kind: EngineTargetKind.Intermediate },
        output: cropped,
      })
      const { data, info } = await sharp(cropped)
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
      expect([info.width, info.height]).toEqual([256, 256])
      let red = 0
      for (let at = 0; at < data.length; at += 3)
        if ((data[at] ?? 0) > 180 && (data[at + 1] ?? 0) < 80) red += 1
      const discShare = (Math.PI * 110 * 110) / (512 * 512)
      expect(red / (256 * 256)).toBeGreaterThan(discShare * 0.95)
      const licence = path.join(
        path.resolve(ONNX_MODELS_ROOT),
        'u2net',
        'LICENSE',
      )
      expect(await readFile(licence, 'utf8')).toContain('Apache License')
    },
    LOAD_AND_RUN_MS,
  )
})
