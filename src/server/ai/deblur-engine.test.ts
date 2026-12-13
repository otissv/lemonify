// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId, DeblurBlur } from '@/features/ai/ai-tools'
import type { DeblurSettings } from '@/features/ai/ai-tools'
import { DeblurRunsOn, deblurModelFor } from '@/lib/ai/deblur-catalogue'
import type { DeblurModel } from '@/lib/ai/deblur-catalogue'

import { AiCancelledError, AiEngineError } from './ai-engine.ts'
import { CpuReason } from './placed-sessions.ts'
import { DeblurEngine } from './deblur-engine.ts'
import type { DeblurSession, DeblurSessionFactory } from './deblur-engine.ts'

const TILE = 8

function small(model: DeblurModel): DeblurModel {
  return { ...model, input: { ...model.input, tile: TILE } }
}

const MODEL = small(deblurModelFor(DeblurBlur.Motion, DeblurRunsOn.Server))
const FOCUS = small(deblurModelFor(DeblurBlur.Focus, DeblurRunsOn.Server))
const MOTION_SETTINGS: DeblurSettings = {
  blur: DeblurBlur.Motion,
  strength: 40,
}

/** A model that makes every square mid grey, and counts its runs. */
class GreySession implements DeblurSession {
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

describe('DeblurEngine (AI tools decisions 65, 66 and 68)', () => {
  let root = ''
  let session: GreySession
  let loads: string[]
  const factory: DeblurSessionFactory = async (file, device) => {
    loads.push(`${device}:${file}`)
    return session
  }

  function engine(
    options: Partial<ConstructorParameters<typeof DeblurEngine>[0]> = {},
  ): DeblurEngine {
    return new DeblurEngine({
      modelsRoot: root,
      device: 'cpu',
      models: [MODEL, FOCUS],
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
    root = await mkdtemp(path.join(os.tmpdir(), 'deblur-engine-'))
    session = new GreySession()
    loads = []
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('sharpens each picture in overlapping squares with the motion model, keeping its size and transparency, and loads the model once', async () => {
    const input = await picture('in.png', 20, 12)
    const second = await picture('two.png', 5, 5)
    const progress: number[] = []
    const results = await engine().run(
      {
        tool: AiToolId.Deblur,
        settings: MOTION_SETTINGS,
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
        tool: AiToolId.Deblur,
        settings: MOTION_SETTINGS,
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

  it('frees the GPU copy when the GPU runs out of memory and sharpens every square on the CPU, loading it once (AI tools decision 49)', async () => {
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
        tool: AiToolId.Deblur,
        settings: MOTION_SETTINGS,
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
        tool: AiToolId.Deblur,
        settings: MOTION_SETTINGS,
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
    )
    session.onRun = () => running.cancel()
    await expect(running.result).rejects.toBeInstanceOf(AiCancelledError)
    expect(session.runs).toBe(1)
  })

  it('says Deblur failed in plain words, keeping the reason for the log', async () => {
    session.fail = new Error('Vulkan device lost')
    const input = await picture('in.png', 8, 8)
    const failure = engine().run(
      {
        tool: AiToolId.Deblur,
        settings: MOTION_SETTINGS,
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
    ).result
    await expect(failure).rejects.toBeInstanceOf(AiEngineError)
    await expect(failure).rejects.toMatchObject({
      message: 'Deblur failed.',
      detail: expect.stringContaining('Vulkan device lost'),
    })
  })

  it('runs the focus model for focus blur, keeping a model loaded for each kind of blur', async () => {
    const input = await picture('in.png', 8, 8)
    const one = engine()
    for (const blur of [DeblurBlur.Focus, DeblurBlur.Motion, DeblurBlur.Focus])
      await one.run(
        {
          tool: AiToolId.Deblur,
          settings: { blur, strength: 100 },
          requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
        },
        () => {},
      ).result
    expect(loads).toEqual([
      `cpu:${path.join(root, FOCUS.directory, FOCUS.file.name)}`,
      `cpu:${path.join(root, MODEL.directory, MODEL.file.name)}`,
    ])
  })

  it("refuses settings that are not Deblur's and a blur it has no model for", async () => {
    const input = await picture('in.png', 8, 8)
    const run = (
      settings: Record<string, unknown>,
      models: DeblurModel[] = [MODEL, FOCUS],
    ) =>
      engine({ models }).run(
        {
          tool: AiToolId.Deblur,
          settings: settings as DeblurSettings,
          requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
        },
        () => {},
      ).result
    await expect(
      run({ blur: DeblurBlur.Focus, strength: 100 }, [MODEL]),
    ).rejects.toThrow('There is no deblurring model for focus blur.')
    await expect(run({ blur: 'shake', strength: 100 })).rejects.toThrow(
      'Those are not Deblur settings.',
    )
    await expect(run({ model: 'restormer-motion' })).rejects.toThrow(
      'Those are not Deblur settings.',
    )
  })

  it("lists its models as Deblur's catalogue, with motion blur as the one a new step starts with", async () => {
    await expect(engine().catalogue(AiToolId.Deblur)).resolves.toEqual({
      tool: AiToolId.Deblur,
      defaultBlur: DeblurBlur.Motion,
      models: [
        {
          name: MODEL.name,
          description: MODEL.description,
          blur: DeblurBlur.Motion,
        },
        {
          name: FOCUS.name,
          description: FOCUS.description,
          blur: DeblurBlur.Focus,
        },
      ],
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
        tool: AiToolId.Deblur,
        settings: MOTION_SETTINGS,
        requests: [{ id: 'a', input, output: path.join(root, 'a.png') }],
      },
      () => {},
    ).result
    await one.close()
    expect(session.released).toBe(true)
  })
})
