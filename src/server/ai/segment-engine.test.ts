// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import type { ClickSelectSettings } from '@/features/ai/ai-tools'
import type { SegmentPromptTensors } from '@/lib/ai/segment'
import { segmentModelManifest } from '@/lib/ai/segment-catalogue'
import type { SegmentModel } from '@/lib/ai/segment-catalogue'

import { AiCancelledError, AiEngineError } from './ai-engine.ts'
import { CpuReason } from './placed-sessions.ts'
import { SegmentEngine } from './segment-engine.ts'
import type {
  SegmentEmbedding,
  SegmentSession,
  SegmentSessionFactory,
} from './segment-engine.ts'

const BASE = segmentModelManifest().models[0]
if (BASE === undefined)
  throw new Error('The catalogue has no segmentation model.')
const MODEL: SegmentModel = {
  ...BASE,
  input: { size: 4, mean: [0, 0, 0], std: [1, 1, 1] },
}

class FakeEmbedding implements SegmentEmbedding {
  released = false
  constructor(readonly picture: number) {}
  release(): void {
    this.released = true
  }
}

/** A model that selects the left half of the square, whatever it is asked. */
class LeftHalfSession implements SegmentSession {
  encodes = 0
  prompts: SegmentPromptTensors[] = []
  embeddings: FakeEmbedding[] = []
  released = false
  failDecode: Error | undefined

  async encode(input: Float32Array): Promise<SegmentEmbedding> {
    expect(input).toHaveLength(3 * 16)
    this.encodes += 1
    const embedding = new FakeEmbedding(this.encodes)
    this.embeddings.push(embedding)
    return embedding
  }

  async decode(embedding: SegmentEmbedding, prompt: SegmentPromptTensors) {
    expect(embedding).toBeInstanceOf(FakeEmbedding)
    if (this.failDecode !== undefined) throw this.failDecode
    this.prompts.push(prompt)
    const masks = new Float32Array(32)
    for (let index = 0; index < 16; index += 1)
      masks[16 + index] = index % 4 < 2 ? 30 : -30
    return {
      masks,
      scores: Float32Array.of(0.1, 0.9),
      count: 2,
      width: 4,
      height: 4,
    }
  }

  async release(): Promise<void> {
    this.released = true
  }
}

function settings(prompt: ClickSelectSettings['prompt']): ClickSelectSettings {
  return { model: MODEL.name, prompt }
}

const CLICK = settings({ points: [{ x: 1, y: 1, include: true }] })

describe('SegmentEngine (AI tools decisions 12 and 13)', () => {
  let root = ''
  let session: LeftHalfSession
  let loads: string[]

  const factory: SegmentSessionFactory = async (paths, device) => {
    loads.push(`${device}:${paths.encoder}:${paths.decoder}`)
    return session
  }

  function engine(
    options: Partial<ConstructorParameters<typeof SegmentEngine>[0]> = {},
  ) {
    return new SegmentEngine({
      modelsRoot: root,
      device: 'cpu',
      models: [MODEL],
      install: async (_root, model) => ({
        encoder: path.join(root, model.encoder.graph.name),
        decoder: path.join(root, model.decoder.graph.name),
      }),
      createSession: factory,
      ...options,
    })
  }

  async function picture(
    name: string,
    width: number,
    height: number,
    colour = '#808080ff',
  ) {
    const file = path.join(root, name)
    await sharp({ create: { width, height, channels: 4, background: colour } })
      .png()
      .toFile(file)
    return file
  }

  function batch(input: string, chosen: ClickSelectSettings, id = 'a') {
    return {
      tool: AiToolId.ClickSelect,
      settings: chosen,
      requests: [{ id, input, output: path.join(root, `${id}.png`) }],
    }
  }

  async function greys(file: string): Promise<Buffer> {
    return (
      await sharp(file)
        .extractChannel(0)
        .raw()
        .toBuffer({ resolveWithObject: true })
    ).data
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'segment-engine-'))
    session = new LeftHalfSession()
    loads = []
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it("writes the best mask as a one-channel PNG of the picture's size, with the clicks scaled into the model's square", async () => {
    const input = await picture('in.png', 8, 4)
    const running = engine().run(
      batch(
        input,
        settings({
          points: [
            { x: 2, y: 2, include: true },
            { x: 6, y: 1, include: false },
          ],
          box: { left: 0, top: 0, width: 8, height: 4 },
        }),
      ),
      () => {},
    )
    expect(await running.result).toEqual([{ id: 'a', width: 8, height: 4 }])
    const written = path.join(root, 'a.png')
    expect((await sharp(written).metadata()).channels).toBe(1)
    const data = await greys(written)
    expect(data[0]).toBe(255)
    expect(data[7]).toBe(0)
    const [asked] = session.prompts
    expect([...(asked?.points ?? [])]).toEqual([1, 1, 3, 0.5])
    expect([...(asked?.labels ?? [])]).toEqual([1n, 0n])
    expect([...(asked?.box ?? [])]).toEqual([0, 0, 4, 2])
    expect(loads).toEqual([
      `cpu:${path.join(root, MODEL.encoder.graph.name)}:${path.join(root, MODEL.decoder.graph.name)}`,
    ])
  })

  it('encodes a picture once and decodes each click on its own, loading the model once', async () => {
    const running = engine()
    const input = await picture('in.png', 4, 4)
    await running.run(batch(input, CLICK, 'a'), () => {}).result
    await running.run(
      batch(input, settings({ points: [{ x: 3, y: 3, include: true }] }), 'b'),
      () => {},
    ).result
    expect(session.encodes).toBe(1)
    expect(session.prompts).toHaveLength(2)
    expect(loads).toHaveLength(1)
  })

  it('encodes a picture again once its pixels change', async () => {
    const running = engine()
    await running.run(batch(await picture('one.png', 4, 4), CLICK), () => {})
      .result
    await running.run(
      batch(await picture('two.png', 4, 4, '#ff0000ff'), CLICK),
      () => {},
    ).result
    expect(session.encodes).toBe(2)
  })

  it('keeps only the most recently used pictures, freeing the one it drops', async () => {
    const running = engine({ keptPictures: 2 })
    const one = await picture('one.png', 4, 4, '#100000ff')
    const two = await picture('two.png', 4, 4, '#200000ff')
    const three = await picture('three.png', 4, 4, '#300000ff')
    await running.run(batch(one, CLICK), () => {}).result
    await running.run(batch(two, CLICK), () => {}).result
    await running.run(batch(one, CLICK), () => {}).result
    await running.run(batch(three, CLICK), () => {}).result
    expect(session.embeddings.map((embedding) => embedding.released)).toEqual([
      false,
      true,
      false,
    ])
    await running.run(batch(one, CLICK), () => {}).result
    expect(session.encodes).toBe(3)
  })

  it('frees every picture and the model when it is closed', async () => {
    const running = engine()
    await running.run(batch(await picture('in.png', 4, 4), CLICK), () => {})
      .result
    await running.close()
    expect(session.embeddings.every((embedding) => embedding.released)).toBe(
      true,
    )
    expect(session.released).toBe(true)
  })

  it("refuses settings that are not Click to select's, and clicks off the picture", async () => {
    const input = await picture('in.png', 4, 4)
    await expect(
      engine().run(
        { ...batch(input, CLICK), settings: { model: MODEL.name } },
        () => {},
      ).result,
    ).rejects.toThrow(AiEngineError)
    await expect(
      engine().run(
        batch(input, settings({ points: [{ x: 5, y: 1, include: true }] })),
        () => {},
      ).result,
    ).rejects.toThrow(/outside the layer/)
    expect(session.encodes).toBe(0)
  })

  it('refuses a model that is not in the catalogue', async () => {
    const input = await picture('in.png', 4, 4)
    await expect(
      engine().run(batch(input, { ...CLICK, model: 'nope' }), () => {}).result,
    ).rejects.toThrow(AiEngineError)
  })

  it('tells the person only that the tool failed when the model fails, and keeps the cause for the log', async () => {
    session.failDecode = new Error('GPU lost')
    const input = await picture('in.png', 4, 4)
    const failed = engine().run(batch(input, CLICK), () => {}).result
    await expect(failed).rejects.toThrow('Click to select failed.')
    await expect(failed).rejects.toMatchObject({
      detail: expect.stringContaining('GPU lost'),
    })
  })

  it('tells the person only that the tool failed when the model cannot load', async () => {
    const input = await picture('in.png', 4, 4)
    const failed = engine({
      createSession: async () => {
        throw new Error('no adapter')
      },
    }).run(batch(input, CLICK), () => {}).result
    await expect(failed).rejects.toThrow('Click to select failed.')
    await expect(failed).rejects.toMatchObject({
      detail: expect.stringContaining('no adapter'),
    })
  })

  it('frees the GPU copy and its encodings when the GPU runs out of memory, and selects again on the CPU (AI tools decision 49)', async () => {
    const input = await picture('in.png', 4, 4)
    const gpu = new LeftHalfSession()
    gpu.failDecode = new Error(
      'vkAllocateMemory failed with VK_ERROR_OUT_OF_DEVICE_MEMORY',
    )
    const heard: CpuReason[] = []
    const devices: string[] = []
    await engine({
      device: 'webgpu',
      freeGpuBytes: async () => undefined,
      createSession: async (_paths, device) => {
        devices.push(device)
        return device === 'webgpu' ? gpu : session
      },
    }).run(
      batch(input, CLICK),
      () => {},
      (reason) => heard.push(reason),
    ).result
    expect(devices).toEqual(['webgpu', 'cpu'])
    expect(gpu.released).toBe(true)
    expect(gpu.embeddings.map((embedding) => embedding.released)).toEqual([
      true,
    ])
    expect(session.encodes).toBe(1)
    expect(session.prompts).toHaveLength(1)
    expect(heard).toEqual([CpuReason.RanOut])
  })

  it('runs on the CPU and says so when the model needs more graphics memory than is free (AI tools decision 49)', async () => {
    const input = await picture('in.png', 4, 4)
    const heard: CpuReason[] = []
    await engine({ device: 'webgpu', freeGpuBytes: async () => 0 }).run(
      batch(input, CLICK),
      () => {},
      (reason) => heard.push(reason),
    ).result
    expect(loads[0]?.startsWith('cpu:')).toBe(true)
    expect(heard).toEqual([CpuReason.NoRoom])
  })

  it('stops when it is cancelled before it starts', async () => {
    const input = await picture('in.png', 4, 4)
    const running = engine().run(batch(input, CLICK), () => {})
    running.cancel()
    await expect(running.result).rejects.toThrow(AiCancelledError)
  })
})
