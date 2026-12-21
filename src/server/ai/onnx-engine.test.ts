// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { onnxModelManifest } from '@/lib/ai/onnx-catalogue'
import type { FaceModel, MatteModel } from '@/lib/ai/onnx-catalogue'
import { detectorOutputNames } from '@/lib/ai/face-restore'

import { AiCancelledError, AiEngineError } from './ai-engine.ts'
import { OnnxEngine } from './onnx-engine.ts'
import { CpuReason } from './placed-sessions.ts'
import type {
  OnnxOutputs,
  OnnxSession,
  OnnxSessionFactory,
} from './onnx-engine.ts'

const BASE = onnxModelManifest().models[0]
if (BASE?.kind !== 'matte')
  throw new Error('The catalogue starts with no matte model.')
const MODEL: MatteModel = {
  ...BASE,
  input: {
    name: 'input_image',
    size: { fit: 'stretch', width: 4, height: 4 },
    mean: [0, 0, 0],
    std: [1, 1, 1],
  },
}

/** A model that selects the left half of what it is given. */
class LeftHalfSession implements OnnxSession {
  runs = 0
  released = false
  async run(input: Float32Array): Promise<OnnxOutputs> {
    this.runs += 1
    expect(input).toHaveLength(3 * 16)
    const output = new Float32Array(16)
    for (let index = 0; index < 16; index += 1)
      output[index] = index % 4 < 2 ? 30 : -30
    return { output_image: output }
  }
  async release(): Promise<void> {
    this.released = true
  }
}

describe('OnnxEngine', () => {
  let root = ''
  let session: LeftHalfSession
  let loads: string[]

  const factory: OnnxSessionFactory = async (file, device) => {
    loads.push(`${device}:${file}`)
    return session
  }

  function engine(
    options: Partial<ConstructorParameters<typeof OnnxEngine>[0]> = {},
  ) {
    return new OnnxEngine({
      modelsRoot: root,
      device: 'cpu',
      models: [MODEL],
      install: async (_root, model) => path.join(root, model.file.name),
      createSession: factory,
      ...options,
    })
  }

  async function picture(name: string, width: number, height: number) {
    const file = path.join(root, name)
    await sharp({
      create: { width, height, channels: 4, background: '#808080ff' },
    })
      .png()
      .toFile(file)
    return file
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'onnx-engine-'))
    session = new LeftHalfSession()
    loads = []
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it("writes each picture's matte as greys at the picture's size, loading the model once", async () => {
    const input = await picture('in.png', 8, 2)
    const running = engine().run(
      {
        tool: AiToolId.RemoveBackground,
        settings: { model: MODEL.name },
        requests: [
          { id: 'a', input, output: path.join(root, 'a.png') },
          { id: 'b', input, output: path.join(root, 'b.png') },
        ],
      },
      () => {},
    )
    expect(await running.result).toEqual([
      { id: 'a', width: 8, height: 2 },
      { id: 'b', width: 8, height: 2 },
    ])
    const written = path.join(root, 'a.png')
    expect((await sharp(written).metadata()).channels).toBe(1)
    const { data } = await sharp(written)
      .extractChannel(0)
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect(data[0]).toBe(255)
    expect(data[7]).toBe(0)
    expect(loads).toEqual([`cpu:${path.join(root, MODEL.file.name)}`])
    expect(session.runs).toBe(2)
  })

  it('gives a long-side model the picture at its own proportions, and stretches its depth so the nearest is white (decisions 23 and 24)', async () => {
    const depthModel: MatteModel = {
      ...MODEL,
      tool: AiToolId.DepthMap,
      name: 'depth',
      input: {
        ...MODEL.input,
        size: { fit: 'long-side', longSide: 8, multiple: 2 },
      },
      output: { name: 'predicted_depth', activation: 'normalise' },
    }
    const sizes: Array<{ width: number; height: number }> = []
    const nearOnTheLeft: OnnxSession = {
      async run(input, size) {
        sizes.push(size)
        expect(input).toHaveLength(3 * size.width * size.height)
        const output = new Float32Array(size.width * size.height)
        for (let index = 0; index < output.length; index += 1)
          output[index] = index % size.width < size.width / 2 ? 9 : 4
        return { predicted_depth: output }
      },
      release: async () => {},
    }
    const input = await picture('wide.png', 16, 4)
    const output = path.join(root, 'depth.png')
    await engine({
      models: [depthModel],
      createSession: async () => nearOnTheLeft,
    }).run(
      {
        tool: AiToolId.DepthMap,
        settings: { model: 'depth' },
        requests: [{ id: 'a', input, output }],
      },
      () => {},
    ).result
    expect(sizes).toEqual([{ width: 8, height: 2 }])
    const { data, info } = await sharp(output)
      .extractChannel(0)
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect([info.width, info.height]).toEqual([16, 4])
    expect(data[0]).toBe(255)
    expect(data[15]).toBe(0)
  })

  describe('on the GPU or the CPU (AI tools decision 49)', () => {
    it('runs on the CPU and says so when the model needs more graphics memory than is free', async () => {
      const input = await picture('in.png', 4, 4)
      const heard: string[] = []
      await engine({
        device: 'webgpu',
        freeGpuBytes: async () => (MODEL.gpuBytes ?? 0) - 1,
      }).run(
        {
          tool: AiToolId.RemoveBackground,
          settings: { model: MODEL.name },
          requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
        },
        () => {},
        (reason) => heard.push(reason),
      ).result
      expect(loads).toEqual([`cpu:${path.join(root, MODEL.file.name)}`])
      expect(heard).toEqual([CpuReason.NoRoom])
    })

    it('runs on the GPU when the model fits', async () => {
      const input = await picture('in.png', 4, 4)
      const heard: string[] = []
      await engine({
        device: 'webgpu',
        freeGpuBytes: async () => MODEL.gpuBytes,
      }).run(
        {
          tool: AiToolId.RemoveBackground,
          settings: { model: MODEL.name },
          requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
        },
        () => {},
        (reason) => heard.push(reason),
      ).result
      expect(loads).toEqual([`webgpu:${path.join(root, MODEL.file.name)}`])
      expect(heard).toEqual([])
    })

    it('frees the GPU copy and runs the picture again on the CPU when the GPU runs out of memory', async () => {
      const input = await picture('in.png', 4, 4)
      const heard: string[] = []
      const gpu: OnnxSession = {
        run: async () => {
          throw new Error(
            'vkAllocateMemory failed with VK_ERROR_OUT_OF_DEVICE_MEMORY',
          )
        },
        release: async () => {
          heard.push('released the GPU copy')
        },
      }
      const output = path.join(root, 'a.png')
      await engine({
        device: 'webgpu',
        freeGpuBytes: async () => undefined,
        createSession: async (file, device) => {
          loads.push(`${device}:${file}`)
          return device === 'webgpu' ? gpu : session
        },
      }).run(
        {
          tool: AiToolId.RemoveBackground,
          settings: { model: MODEL.name },
          requests: [{ id: 'a', input, output }],
        },
        () => {},
        (reason) => heard.push(reason),
      ).result
      expect(loads).toEqual([
        `webgpu:${path.join(root, MODEL.file.name)}`,
        `cpu:${path.join(root, MODEL.file.name)}`,
      ])
      expect(heard).toEqual(['released the GPU copy', CpuReason.RanOut])
      expect(session.runs).toBe(1)
      expect((await sharp(output).metadata()).width).toBe(4)
    })

    it('fails with the plain message, not on the CPU, for any other GPU failure', async () => {
      const input = await picture('in.png', 4, 4)
      const running = engine({
        device: 'webgpu',
        freeGpuBytes: async () => undefined,
        createSession: async (file, device) => {
          loads.push(`${device}:${file}`)
          return {
            run: async () => {
              throw new Error('Too many storage buffers in shader.')
            },
            release: async () => {},
          }
        },
      }).run(
        {
          tool: AiToolId.RemoveBackground,
          settings: { model: MODEL.name },
          requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
        },
        () => {},
      )
      await expect(running.result).rejects.toThrow(AiEngineError)
      expect(loads).toHaveLength(1)
    })
  })

  it('says how far the batch is', async () => {
    const input = await picture('in.png', 4, 4)
    const seen: number[] = []
    await engine().run(
      {
        tool: AiToolId.RemoveBackground,
        settings: { model: MODEL.name },
        requests: [
          { id: 'a', input, output: path.join(root, 'a.png') },
          { id: 'b', input, output: path.join(root, 'b.png') },
        ],
      },
      (fraction) => seen.push(fraction),
    ).result
    expect(seen.at(-1)).toBe(1)
    expect(seen).toContain(0.5)
  })

  it('refuses a model the catalogue does not have for the tool', async () => {
    const running = engine().run(
      {
        tool: AiToolId.RemoveBackground,
        settings: { model: 'nope' },
        requests: [],
      },
      () => {},
    )
    await expect(running.result).rejects.toThrow(AiEngineError)
  })

  it('refuses a model that only runs in the browser (decision 11)', async () => {
    const running = engine({ models: undefined }).run(
      {
        tool: AiToolId.RemoveBackground,
        settings: { model: 'isnet-general-use' },
        requests: [],
      },
      () => {},
    )
    await expect(running.result).rejects.toThrow(AiEngineError)
  })

  it('stops between pictures when cancelled', async () => {
    const input = await picture('in.png', 4, 4)
    const running = engine().run(
      {
        tool: AiToolId.RemoveBackground,
        settings: { model: MODEL.name },
        requests: [
          { id: 'a', input, output: path.join(root, 'a.png') },
          { id: 'b', input, output: path.join(root, 'b.png') },
        ],
      },
      () => {},
    )
    running.cancel()
    await expect(running.result).rejects.toThrow(AiCancelledError)
    expect(session.runs).toBe(0)
  })

  it('tells the person only that the tool failed when the GPU cannot load the model, and keeps the cause for the log', async () => {
    const input = await picture('in.png', 4, 4)
    const running = engine({
      device: 'webgpu',
      createSession: async () => {
        throw new Error('no adapter')
      },
    }).run(
      {
        tool: AiToolId.RemoveBackground,
        settings: { model: MODEL.name },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
    )
    const error = await running.result.then(
      () => undefined,
      (reason: unknown) => reason,
    )
    expect(error).toBeInstanceOf(AiEngineError)
    if (!(error instanceof AiEngineError)) return
    expect(error.message).toBe('Remove background failed.')
    expect(error.detail).toMatch(
      /could not load BiRefNet lite on the GPU.*LEMONIFY_ONNX_DEVICE=cpu.*no adapter/,
    )
  })

  it('frees the loaded models when closed', async () => {
    const input = await picture('in.png', 4, 4)
    const onnx = engine()
    await onnx.run(
      {
        tool: AiToolId.RemoveBackground,
        settings: { model: MODEL.name },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
    ).result
    await onnx.close()
    expect(session.released).toBe(true)
  })

  it('tells the person only that the tool failed when the model fails while it runs, and keeps the cause for the log', async () => {
    const input = await picture('in.png', 4, 4)
    const failing: OnnxSession = {
      run: async () => {
        throw new Error('Too many storage buffers in shader')
      },
      release: async () => {},
    }
    const running = engine({
      device: 'webgpu',
      createSession: async () => failing,
    }).run(
      {
        tool: AiToolId.RemoveBackground,
        settings: { model: MODEL.name },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
    )
    const error = await running.result.then(
      () => undefined,
      (reason: unknown) => reason,
    )
    expect(error).toBeInstanceOf(AiEngineError)
    if (!(error instanceof AiEngineError)) return
    expect(error.message).toBe('Remove background failed.')
    expect(error.detail).toMatch(
      /BiRefNet lite failed while running on the GPU.*LEMONIFY_ONNX_DEVICE=cpu.*Too many storage buffers/,
    )
  })

  describe('Face selection (AI tools decisions 50 to 53)', () => {
    const FINDER = 64
    const FACES: FaceModel = {
      kind: 'faces',
      name: 'yunet',
      tool: AiToolId.FaceSelection,
      description: 'YuNet',
      runsOn: MODEL.runsOn,
      directory: 'yunet',
      gpuBytes: MODEL.gpuBytes,
      file: MODEL.file,
      licenceFile: MODEL.licenceFile,
      licence: MODEL.licence,
      input: { name: 'input', size: FINDER },
    }

    /** YuNet's outputs with one sure face, centred at (16, 16) of its square and 16 pixels wide. */
    function oneFace(): OnnxOutputs {
      const outputs: Record<string, Float32Array> = {}
      for (const name of detectorOutputNames()) {
        const [kind, strideText] = name.split('_')
        const anchors = (FINDER / Number(strideText)) ** 2
        const width = { cls: 1, obj: 1, bbox: 4, kps: 10 }[kind ?? 'cls'] ?? 1
        outputs[name] = new Float32Array(anchors * width)
      }
      ;(outputs.cls_32 as Float32Array)[0] = 1
      ;(outputs.obj_32 as Float32Array)[0] = 1
      ;(outputs.bbox_32 as Float32Array).set([
        0.5,
        0.5,
        Math.log(0.5),
        Math.log(0.5),
      ])
      return outputs
    }

    class FaceSession implements OnnxSession {
      sizes: Array<{ width: number; height: number }> = []
      released = false
      onRun: (() => void) | undefined
      async run(
        input: Float32Array,
        size: { width: number; height: number },
      ): Promise<OnnxOutputs> {
        expect(input).toHaveLength(3 * FINDER * FINDER)
        this.sizes.push(size)
        this.onRun?.()
        return oneFace()
      }
      async release(): Promise<void> {
        this.released = true
      }
    }

    it('covers each face found with a soft white ellipse a quarter larger than it, black elsewhere, loading YuNet once', async () => {
      const faces = new FaceSession()
      const input = await picture('people.png', 64, 48)
      const output = path.join(root, 'faces.png')
      const results = await engine({
        models: [FACES],
        createSession: async (file, device) => {
          loads.push(`${device}:${file}`)
          return faces
        },
      }).run(
        {
          tool: AiToolId.FaceSelection,
          settings: { model: 'yunet' },
          requests: [{ id: 'a', input, output }],
        },
        () => {},
      ).result
      expect(results).toEqual([{ id: 'a', width: 64, height: 48 }])
      const { data, info } = await sharp(output)
        .extractChannel(0)
        .raw()
        .toBuffer({ resolveWithObject: true })
      expect([info.width, info.height]).toEqual([64, 48])
      const at = (x: number, y: number): number => data[y * 64 + x] ?? -1
      expect(at(16, 16)).toBe(255)
      expect(at(16, 25)).toBeLessThan(255)
      expect(at(16, 25)).toBeGreaterThan(0)
      expect(at(60, 40)).toBe(0)
      expect(faces.sizes).toEqual([{ width: FINDER, height: FINDER }])
      expect(loads).toHaveLength(1)
    })

    it('searches a large picture in tiles as well as whole, and stops between tiles when cancelled', async () => {
      const faces = new FaceSession()
      const input = await picture('crowd.png', 1000, 700)
      let running: ReturnType<OnnxEngine['run']> | undefined
      faces.onRun = () => {
        if (faces.sizes.length === 2) running?.cancel()
      }
      running = engine({
        models: [FACES],
        createSession: async () => faces,
      }).run(
        {
          tool: AiToolId.FaceSelection,
          settings: { model: 'yunet' },
          requests: [{ id: 'a', input, output: path.join(root, 'c.png') }],
        },
        () => {},
      )
      await expect(running.result).rejects.toThrow(AiCancelledError)
      expect(faces.sizes).toHaveLength(2)
    })
  })
})
