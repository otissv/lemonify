// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { denoiseModelManifest } from '@/lib/ai/denoise-catalogue'
import type { DenoiseModel } from '@/lib/ai/denoise-catalogue'

import { AiCancelledError, AiEngineError } from './ai-engine.ts'
import { CpuReason } from './placed-sessions.ts'
import { DenoiseEngine } from './denoise-engine.ts'
import type { DenoiseSession, DenoiseSessionFactory } from './denoise-engine.ts'

const BASE = denoiseModelManifest().models[0]
if (BASE === undefined) throw new Error('The catalogue has no denoising model.')
const TILE = 8
const MODEL: DenoiseModel = { ...BASE, input: { ...BASE.input, tile: TILE } }

/** A model that makes every square mid grey, and counts its runs. */
class GreySession implements DenoiseSession {
  runs = 0
  released = false
  fail: Error | undefined
  onRun: (() => void) | undefined

  async run(input: Float32Array): Promise<Float32Array> {
    expect(input).toHaveLength(3 * TILE * TILE)
    if (this.fail !== undefined) throw this.fail
    this.runs += 1
    this.onRun?.()
    return new Float32Array(input.length).fill(0.5)
  }

  async release(): Promise<void> {
    this.released = true
  }
}

describe('DenoiseEngine (AI tools decisions 35 to 37)', () => {
  let root = ''
  let session: GreySession
  let loads: string[]
  const factory: DenoiseSessionFactory = async (file, device) => {
    loads.push(`${device}:${file}`)
    return session
  }

  function engine(
    options: Partial<ConstructorParameters<typeof DenoiseEngine>[0]> = {},
  ): DenoiseEngine {
    return new DenoiseEngine({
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
    root = await mkdtemp(path.join(os.tmpdir(), 'denoise-engine-'))
    session = new GreySession()
    loads = []
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('denoises each picture in overlapping squares, keeping its size and transparency, and loads the model once', async () => {
    const input = await picture('in.png', 20, 12)
    const second = await picture('two.png', 5, 5)
    const progress: number[] = []
    const results = await engine().run(
      {
        tool: AiToolId.Denoise,
        settings: { model: MODEL.name },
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
    expect([...data.subarray(0, 4)]).toEqual([128, 128, 128, 128])
    expect(loads).toEqual([
      `cpu:${path.join(root, MODEL.directory, MODEL.file.name)}`,
    ])
    expect(session.runs).toBeGreaterThan(2)
    expect(progress.at(-1)).toBe(1)
    for (const [index, value] of progress.entries())
      expect(value).toBeGreaterThanOrEqual(progress[index - 1] ?? 0)
  })

  it('runs on the CPU and says so when the model needs more graphics memory than is free (AI tools decision 49)', async () => {
    const input = await picture('in.png', 20, 12)
    const heard: CpuReason[] = []
    await engine({
      device: 'webgpu',
      freeGpuBytes: async () => MODEL.gpuBytes - 1,
    }).run(
      {
        tool: AiToolId.Denoise,
        settings: { model: MODEL.name },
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

  it('frees the GPU copy when the GPU runs out of memory and denoises every square on the CPU, loading it once (AI tools decision 49)', async () => {
    const input = await picture('in.png', 20, 12)
    const gpu = new GreySession()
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
        tool: AiToolId.Denoise,
        settings: { model: MODEL.name },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
      (reason) => heard.push(reason),
    ).result
    const file = path.join(root, MODEL.directory, MODEL.file.name)
    expect(loads).toEqual([`webgpu:${file}`, `cpu:${file}`])
    expect(gpu.released).toBe(true)
    expect(session.runs).toBeGreaterThan(2)
    expect(new Set(heard)).toEqual(new Set([CpuReason.RanOut]))
  })

  it('stops between squares when cancelled', async () => {
    const input = await picture('in.png', 40, 40)
    const running = engine().run(
      {
        tool: AiToolId.Denoise,
        settings: { model: MODEL.name },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
    )
    session.onRun = () => running.cancel()
    await expect(running.result).rejects.toBeInstanceOf(AiCancelledError)
    expect(session.runs).toBe(1)
  })

  it('says Denoise failed in plain words, keeping the reason for the log', async () => {
    session.fail = new Error('Vulkan device lost')
    const input = await picture('in.png', 8, 8)
    const failure = engine().run(
      {
        tool: AiToolId.Denoise,
        settings: { model: MODEL.name },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
    ).result
    await expect(failure).rejects.toBeInstanceOf(AiEngineError)
    await expect(failure).rejects.toMatchObject({
      message: 'Denoise failed.',
      detail: expect.stringContaining('Vulkan device lost'),
    })
  })

  it("refuses settings that are not Denoise's and a model it does not have", async () => {
    const input = await picture('in.png', 8, 8)
    const run = (settings: Record<string, unknown>) =>
      engine().run(
        {
          tool: AiToolId.Denoise,
          settings: settings as { model: string },
          requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
        },
        () => {},
      ).result
    await expect(run({ model: 'other' })).rejects.toThrow(
      'There is no denoising model "other".',
    )
    await expect(run({ scale: 2 })).rejects.toThrow(
      'Those are not Denoise settings.',
    )
  })

  it("lists its models as Denoise's catalogue, the first as the one a new step starts with", async () => {
    await expect(engine().catalogue(AiToolId.Denoise)).resolves.toEqual({
      tool: AiToolId.Denoise,
      defaultModel: MODEL.name,
      models: [{ name: MODEL.name, description: MODEL.description }],
    })
    await expect(engine().catalogue(AiToolId.Upscale)).rejects.toThrow(
      AiEngineError,
    )
  })

  it('releases the loaded model when closed', async () => {
    const one = engine()
    const input = await picture('in.png', 8, 8)
    await one.run(
      {
        tool: AiToolId.Denoise,
        settings: { model: MODEL.name },
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
    ).result
    await one.close()
    expect(session.released).toBe(true)
  })
})
