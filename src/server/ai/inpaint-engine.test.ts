// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { ObjectRemovalSettings } from '@/features/ai/ai-tools'
import { AiToolId } from '@/features/ai/ai-tools'
import { NOTHING_TO_REMOVE } from '@/features/ai/object-area'
import { inpaintModelManifest } from '@/lib/ai/inpaint-catalogue'
import type { InpaintModel } from '@/lib/ai/inpaint-catalogue'

import { AiCancelledError, AiEngineError } from './ai-engine.ts'
import { CpuReason } from './placed-sessions.ts'
import { InpaintEngine } from './inpaint-engine.ts'
import type { InpaintSession, InpaintSessionFactory } from './inpaint-engine.ts'
import { storedAreaPng } from './stored-area.ts'

const BASE = inpaintModelManifest().models[0]
if (BASE === undefined)
  throw new Error('The catalogue has no inpainting model.')
const MODEL: InpaintModel = {
  ...BASE,
  input: { ...BASE.input, size: 4, minimum: 4 },
}

/** A model that paints the whole square one colour, and remembers the masks it was given. */
class OneColourSession implements InpaintSession {
  masks: Float32Array[] = []
  released = false
  fail: Error | undefined

  async run(image: Float32Array, mask: Float32Array): Promise<Float32Array> {
    expect(image).toHaveLength(3 * 16)
    if (this.fail !== undefined) throw this.fail
    this.masks.push(mask)
    const output = new Float32Array(3 * 16)
    output.fill(10, 0, 16)
    output.fill(20, 16, 32)
    output.fill(30, 32, 48)
    return output
  }

  async release(): Promise<void> {
    this.released = true
  }
}

async function areaSettings(box: {
  left: number
  top: number
  width: number
  height: number
}): Promise<ObjectRemovalSettings> {
  const greys = new Uint8Array(box.width * box.height).fill(255)
  return {
    model: MODEL.name,
    area: { ...box, png: await storedAreaPng(greys, box.width, box.height) },
  }
}

describe('InpaintEngine (AI tools decisions 16 to 20)', () => {
  let root = ''
  let session: OneColourSession
  let loads: string[]
  const factory: InpaintSessionFactory = async (file, device) => {
    loads.push(`${device}:${file}`)
    return session
  }

  function engine(
    options: Partial<ConstructorParameters<typeof InpaintEngine>[0]> = {},
  ): InpaintEngine {
    return new InpaintEngine({
      modelsRoot: root,
      device: 'cpu',
      models: [MODEL],
      install: async (where, model) =>
        path.join(where, model.directory, model.file.name),
      createSession: factory,
      ...options,
    })
  }

  async function picture(width: number, height: number): Promise<string> {
    const input = path.join(root, `in-${width}x${height}.png`)
    await sharp({
      create: {
        width,
        height,
        channels: 4,
        background: { r: 200, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toFile(input)
    return input
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'inpaint-engine-'))
    session = new OneColourSession()
    loads = []
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('fills one crop around the area and writes it as RGBA, opaque only where the area is', async () => {
    const input = await picture(8, 8)
    const output = path.join(root, 'out.png')
    const settings = await areaSettings({
      left: 3,
      top: 3,
      width: 2,
      height: 2,
    })
    const running = engine().run(
      {
        tool: AiToolId.ObjectRemoval,
        settings,
        requests: [{ id: 'a', input, output }],
      },
      () => {},
    )
    const [result] = await running.result
    expect(result).toEqual({ id: 'a', width: 4, height: 4 })
    const { data, info } = await sharp(output)
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect(info.channels).toBe(4)
    expect([...data.subarray(0, 4)]).toEqual([10, 20, 30, 0])
    const inside = (1 * 4 + 1) * 4
    expect([...data.subarray(inside, inside + 4)]).toEqual([10, 20, 30, 255])
    expect(session.masks[0]?.[1 * 4 + 1]).toBe(1)
    expect(session.masks[0]?.[0]).toBe(0)
  })

  it('loads the model once on the device and frees it when closed', async () => {
    const run = engine()
    const settings = await areaSettings({
      left: 0,
      top: 0,
      width: 1,
      height: 1,
    })
    for (const id of ['a', 'b']) {
      await run.run(
        {
          tool: AiToolId.ObjectRemoval,
          settings,
          requests: [
            {
              id,
              input: await picture(4, 4),
              output: path.join(root, `${id}.png`),
            },
          ],
        },
        () => {},
      ).result
    }
    expect(loads).toEqual([`cpu:${path.join(root, 'lama', 'lama_fp32.onnx')}`])
    await run.close()
    expect(session.released).toBe(true)
  })

  it('refuses an area that marks nothing, and one off the picture', async () => {
    const input = await picture(4, 4)
    const empty: ObjectRemovalSettings = {
      model: MODEL.name,
      area: {
        left: 0,
        top: 0,
        width: 2,
        height: 2,
        png: await storedAreaPng(new Uint8Array(4), 2, 2),
      },
    }
    await expect(
      engine().run(
        {
          tool: AiToolId.ObjectRemoval,
          settings: empty,
          requests: [{ id: 'a', input, output: path.join(root, 'o.png') }],
        },
        () => {},
      ).result,
    ).rejects.toThrow(NOTHING_TO_REMOVE)
    const off = await areaSettings({ left: 3, top: 3, width: 2, height: 2 })
    await expect(
      engine().run(
        {
          tool: AiToolId.ObjectRemoval,
          settings: off,
          requests: [{ id: 'a', input, output: path.join(root, 'o.png') }],
        },
        () => {},
      ).result,
    ).rejects.toThrow(AiEngineError)
  })

  it("refuses settings that are not Object removal's and a model it does not have", async () => {
    await expect(
      engine().run(
        {
          tool: AiToolId.ObjectRemoval,
          settings: { model: 'lama' },
          requests: [],
        },
        () => {},
      ).result,
    ).rejects.toThrow('Those are not Object removal settings.')
    const settings = {
      ...(await areaSettings({ left: 0, top: 0, width: 1, height: 1 })),
      model: 'nope',
    }
    await expect(
      engine().run(
        { tool: AiToolId.ObjectRemoval, settings, requests: [] },
        () => {},
      ).result,
    ).rejects.toThrow('There is no inpainting model "nope".')
  })

  it('says only that Object removal failed, keeping what failed for the log', async () => {
    session.fail = new Error('out of memory')
    const settings = await areaSettings({
      left: 0,
      top: 0,
      width: 1,
      height: 1,
    })
    const failing = engine().run(
      {
        tool: AiToolId.ObjectRemoval,
        settings,
        requests: [
          {
            id: 'a',
            input: await picture(4, 4),
            output: path.join(root, 'o.png'),
          },
        ],
      },
      () => {},
    ).result
    await expect(failing).rejects.toThrow('Object removal failed.')
    await failing.catch((error: unknown) => {
      expect(error).toBeInstanceOf(AiEngineError)
      expect((error as AiEngineError).detail).toContain('out of memory')
    })
    const broken = engine({
      createSession: async () => {
        throw new Error('no adapter')
      },
    })
    const loading = broken.run(
      {
        tool: AiToolId.ObjectRemoval,
        settings,
        requests: [
          {
            id: 'a',
            input: await picture(4, 4),
            output: path.join(root, 'o.png'),
          },
        ],
      },
      () => {},
    ).result
    await expect(loading).rejects.toThrow('Object removal failed.')
  })

  it('frees the GPU copy when the GPU runs out of memory and fills the area again on the CPU (AI tools decision 49)', async () => {
    const gpu = new OneColourSession()
    gpu.fail = new Error(
      'vkAllocateMemory failed with VK_ERROR_OUT_OF_DEVICE_MEMORY',
    )
    const heard: CpuReason[] = []
    const devices: string[] = []
    const output = path.join(root, 'o.png')
    await engine({
      device: 'webgpu',
      freeGpuBytes: async () => undefined,
      createSession: async (_file, device) => {
        devices.push(device)
        return device === 'webgpu' ? gpu : session
      },
    }).run(
      {
        tool: AiToolId.ObjectRemoval,
        settings: await areaSettings({ left: 0, top: 0, width: 1, height: 1 }),
        requests: [{ id: 'a', input: await picture(4, 4), output }],
      },
      () => {},
      (reason) => heard.push(reason),
    ).result
    expect(devices).toEqual(['webgpu', 'cpu'])
    expect(gpu.released).toBe(true)
    expect(session.masks).toHaveLength(1)
    expect(heard).toEqual([CpuReason.RanOut])
    expect((await sharp(output).metadata()).width).toBe(4)
  })

  it('runs on the CPU and says so when the model needs more graphics memory than is free (AI tools decision 49)', async () => {
    const heard: CpuReason[] = []
    await engine({ device: 'webgpu', freeGpuBytes: async () => 0 }).run(
      {
        tool: AiToolId.ObjectRemoval,
        settings: await areaSettings({ left: 0, top: 0, width: 1, height: 1 }),
        requests: [
          {
            id: 'a',
            input: await picture(4, 4),
            output: path.join(root, 'o.png'),
          },
        ],
      },
      () => {},
      (reason) => heard.push(reason),
    ).result
    expect(loads[0]?.startsWith('cpu:')).toBe(true)
    expect(heard).toEqual([CpuReason.NoRoom])
  })

  it('stops when cancelled, and reports progress as each picture is filled', async () => {
    const settings = await areaSettings({
      left: 0,
      top: 0,
      width: 1,
      height: 1,
    })
    const running = engine().run(
      {
        tool: AiToolId.ObjectRemoval,
        settings,
        requests: [
          {
            id: 'a',
            input: await picture(4, 4),
            output: path.join(root, 'o.png'),
          },
        ],
      },
      () => {},
    )
    running.cancel()
    await expect(running.result).rejects.toBeInstanceOf(AiCancelledError)
    const progress: number[] = []
    await engine().run(
      {
        tool: AiToolId.ObjectRemoval,
        settings,
        requests: [
          {
            id: 'a',
            input: await picture(4, 4),
            output: path.join(root, 'p.png'),
          },
        ],
      },
      (fraction) => progress.push(fraction),
    ).result
    expect(progress).toEqual([1])
  })
})
