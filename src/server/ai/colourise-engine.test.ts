// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { colouriseModelManifest } from '@/lib/ai/colourise-catalogue'
import type { ColouriseModel } from '@/lib/ai/colourise-catalogue'
import { labToSrgb, srgbToLab } from '@/lib/ai/colourise'

import { AiCancelledError, AiEngineError } from './ai-engine.ts'
import { CpuReason } from './placed-sessions.ts'
import { ColouriseEngine } from './colourise-engine.ts'
import type {
  ColouriseSession,
  ColouriseSessionFactory,
} from './colourise-engine.ts'

const BASE = colouriseModelManifest().models[0]
if (BASE === undefined)
  throw new Error('The catalogue has no colourising model.')
const SIZE = 8
const MODEL: ColouriseModel = { ...BASE, input: { ...BASE.input, size: SIZE } }
const A = 20
const B = -30

/** A model that colours every square with the same a and b, and counts its runs. */
class TintSession implements ColouriseSession {
  runs = 0
  released = false
  fail: Error | undefined
  onRun: (() => void) | undefined

  async run(input: Float32Array): Promise<Float32Array> {
    expect(input).toHaveLength(3 * SIZE * SIZE)
    if (this.fail !== undefined) throw this.fail
    this.runs += 1
    this.onRun?.()
    const ab = new Float32Array(2 * SIZE * SIZE)
    ab.fill(A, 0, SIZE * SIZE)
    ab.fill(B, SIZE * SIZE)
    return ab
  }

  async release(): Promise<void> {
    this.released = true
  }
}

describe('ColouriseEngine (AI tools decisions 60 and 62)', () => {
  let root = ''
  let session: TintSession
  let loads: string[]
  const factory: ColouriseSessionFactory = async (file, device) => {
    loads.push(`${device}:${file}`)
    return session
  }

  function engine(
    options: Partial<ConstructorParameters<typeof ColouriseEngine>[0]> = {},
  ): ColouriseEngine {
    return new ColouriseEngine({
      modelsRoot: root,
      device: 'cpu',
      models: [MODEL],
      install: async (where, model) =>
        path.join(where, model.directory, model.file.name),
      createSession: factory,
      ...options,
    })
  }

  async function picture(name: string, width: number, height: number) {
    const file = path.join(root, name)
    await sharp({
      create: {
        width,
        height,
        channels: 4,
        background: { r: 200, g: 10, b: 30, alpha: 0.5 },
      },
    })
      .png()
      .toFile(file)
    return file
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'colourise-engine-'))
    session = new TintSession()
    loads = []
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('colours each picture by the model, keeping its size, lightness and transparency, and loads the model once', async () => {
    const input = await picture('in.png', 20, 12)
    const second = await picture('two.png', 5, 5)
    const progress: number[] = []
    const results = await engine().run(
      {
        tool: AiToolId.Colourise,
        settings: { model: MODEL.name, strength: 40 },
        requests: [
          { id: 'a', input, output: path.join(root, 'a.png') },
          { id: 'b', input: second, output: path.join(root, 'b.png') },
        ],
      },
      (fraction) => progress.push(fraction),
    ).result
    expect(results).toEqual([
      { id: 'a', width: 20, height: 12 },
      { id: 'b', width: 5, height: 5 },
    ])
    const { data, info } = await sharp(path.join(root, 'a.png'))
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect([info.width, info.height, info.channels]).toEqual([20, 12, 4])
    const [lightness] = srgbToLab(200 / 255, 10 / 255, 30 / 255)
    const expected = labToSrgb(lightness, A, B).map((value) =>
      Math.round(Math.min(1, Math.max(0, value)) * 255),
    )
    expect([...data.subarray(0, 4)]).toEqual([...expected, 128])
    expect(loads).toEqual([
      `cpu:${path.join(root, MODEL.directory, MODEL.file.name)}`,
    ])
    expect(session.runs).toBe(2)
    expect(progress).toEqual([0.5, 1])
  })

  it('runs on the CPU and says so when the model needs more graphics memory than is free (AI tools decision 49)', async () => {
    const input = await picture('in.png', 20, 12)
    const heard: CpuReason[] = []
    await engine({
      device: 'webgpu',
      freeGpuBytes: async () => MODEL.gpuBytes - 1,
    }).run(
      {
        tool: AiToolId.Colourise,
        settings: { model: MODEL.name, strength: 100 },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
      (reason) => heard.push(reason),
    ).result
    expect(loads).toEqual([
      `cpu:${path.join(root, MODEL.directory, MODEL.file.name)}`,
    ])
    expect(new Set(heard)).toEqual(new Set([CpuReason.NoRoom]))
  })

  it('frees the GPU copy when the GPU runs out of memory and colours the picture on the CPU, loading it once (AI tools decision 49)', async () => {
    const input = await picture('in.png', 20, 12)
    const gpu = new TintSession()
    gpu.fail = new Error(
      'vkAllocateMemory failed with VK_ERROR_OUT_OF_DEVICE_MEMORY',
    )
    const heard: CpuReason[] = []
    await engine({
      device: 'webgpu',
      freeGpuBytes: async () => undefined,
      createSession: async (file, device) => {
        loads.push(`${device}:${file}`)
        return device === 'webgpu' ? gpu : session
      },
    }).run(
      {
        tool: AiToolId.Colourise,
        settings: { model: MODEL.name, strength: 100 },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
      (reason) => heard.push(reason),
    ).result
    const file = path.join(root, MODEL.directory, MODEL.file.name)
    expect(loads).toEqual([`webgpu:${file}`, `cpu:${file}`])
    expect(gpu.released).toBe(true)
    expect(session.runs).toBe(1)
    expect(new Set(heard)).toEqual(new Set([CpuReason.RanOut]))
  })

  it('stops between pictures when cancelled', async () => {
    const input = await picture('in.png', 40, 40)
    const running = engine().run(
      {
        tool: AiToolId.Colourise,
        settings: { model: MODEL.name, strength: 100 },
        requests: [
          { id: 'a', input, output: path.join(root, 'a.png') },
          { id: 'b', input, output: path.join(root, 'b.png') },
        ],
      },
      () => {},
    )
    session.onRun = () => running.cancel()
    await expect(running.result).rejects.toBeInstanceOf(AiCancelledError)
    expect(session.runs).toBe(1)
  })

  it('says Colourise failed in plain words, keeping the reason for the log', async () => {
    session.fail = new Error('Vulkan device lost')
    const input = await picture('in.png', 8, 8)
    const failure = engine().run(
      {
        tool: AiToolId.Colourise,
        settings: { model: MODEL.name, strength: 100 },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
    ).result
    await expect(failure).rejects.toBeInstanceOf(AiEngineError)
    await expect(failure).rejects.toMatchObject({
      message: 'Colourise failed.',
      detail: expect.stringContaining('Vulkan device lost'),
    })
  })

  it("refuses settings that are not Colourise's and a model it does not have", async () => {
    const input = await picture('in.png', 8, 8)
    const run = (settings: Record<string, unknown>) =>
      engine().run(
        {
          tool: AiToolId.Colourise,
          settings: settings as { model: string; strength: number },
          requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
        },
        () => {},
      ).result
    await expect(run({ model: 'other', strength: 100 })).rejects.toThrow(
      'There is no colourising model "other".',
    )
    await expect(run({ model: MODEL.name })).rejects.toThrow(
      'Those are not Colourise settings.',
    )
  })

  it("lists its models as Colourise's catalogue, the first as the one a new step starts with", async () => {
    await expect(engine().catalogue(AiToolId.Colourise)).resolves.toEqual({
      tool: AiToolId.Colourise,
      defaultModel: MODEL.name,
      models: [{ name: MODEL.name, description: MODEL.description }],
    })
    await expect(engine().catalogue(AiToolId.Denoise)).rejects.toThrow(
      AiEngineError,
    )
  })

  it('releases the loaded model when closed', async () => {
    const one = engine()
    const input = await picture('in.png', 8, 8)
    await one.run(
      {
        tool: AiToolId.Colourise,
        settings: { model: MODEL.name, strength: 100 },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
    ).result
    await one.close()
    expect(session.released).toBe(true)
  })
})
