// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import type { GenerativeFillSettings } from '@/features/ai/ai-tools'
import { NOTHING_TO_FILL } from '@/features/ai/generative-fill'
import { defaultGenerativeFillModel } from '@/lib/ai/generative-fill-catalogue'
import type { GenerativeFillModel } from '@/lib/ai/generative-fill-catalogue'
import type { GenerativeFillModelPaths } from '@/lib/ai/onnx-models'

import { AiCancelledError, AiEngineError } from './ai-engine.ts'
import type { OnnxDevice } from '../config/config.ts'
import { GenerativeFillEngine } from './generative-fill-engine.ts'
import type {
  FillGraph,
  GraphFeeds,
  GraphOutputs,
  GraphSession,
} from './generative-fill-graphs.ts'
import { CpuReason } from './placed-sessions.ts'
import { storedAreaPng } from './stored-area.ts'

const SIZE = 16
const SIDE = 2
const EMBEDDING = 4
const HIDDEN = 3
const TOKENS = 6
const PRIOR_STEPS = 3
const DECODER_STEPS = 4
const GIB = 2 ** 30

const BASE = defaultGenerativeFillModel()
const MODEL: GenerativeFillModel = {
  ...BASE,
  tokenizer: { ...BASE.tokenizer, length: TOKENS },
  prior: { ...BASE.prior, steps: PRIOR_STEPS },
  decoder: { ...BASE.decoder, steps: DECODER_STEPS },
  crop: { size: SIZE, minimum: SIZE, latentScale: SIZE / SIDE },
}

const VOCAB = {
  '<|startoftext|>': 0,
  '<|endoftext|>': 1,
  'a</w>': 2,
  'b</w>': 3,
}

type Call = { graph: FillGraph; device: OnnxDevice; feeds: GraphFeeds }

/** Graphs that give outputs of the right shapes, and remember what they were given and when they were loaded and freed. */
class FakeGraphs {
  calls: Call[] = []
  events: string[] = []
  loaded = new Set<FillGraph>()
  mostLoaded = 0
  failOnGpu: Partial<Record<FillGraph, Error>> = {}
  onRun: ((call: Call) => void) | undefined

  load = async (
    graph: FillGraph,
    _file: string,
    device: OnnxDevice,
  ): Promise<GraphSession> => {
    const failure = this.failOnGpu[graph]
    if (device === 'webgpu' && failure !== undefined) throw failure
    this.events.push(`load ${graph} on ${device}`)
    this.loaded.add(graph)
    this.mostLoaded = Math.max(this.mostLoaded, this.loaded.size)
    return {
      run: async (feeds) => {
        const call = { graph, device, feeds }
        this.calls.push(call)
        this.onRun?.(call)
        return outputsOf(graph, feeds)
      },
      release: async () => {
        this.events.push(`free ${graph}`)
        this.loaded.delete(graph)
      },
    }
  }
}

function floats(feeds: GraphFeeds, name: string): Float32Array {
  const tensor = feeds[name]
  if (tensor === undefined || !(tensor.data instanceof Float32Array))
    throw new Error(`No float32 ${name}.`)
  return tensor.data
}

function outputsOf(graph: FillGraph, feeds: GraphFeeds): GraphOutputs {
  switch (graph) {
    case 'textEncoder':
      return {
        text_embeds: new Float32Array(2 * EMBEDDING).fill(0.5),
        last_hidden_state: new Float32Array(2 * TOKENS * HIDDEN).fill(0.25),
      }
    case 'prior':
      return {
        predicted_image_embedding: floats(feeds, 'hidden_states').map(() => 1),
      }
    case 'movqEncoder':
      return { latents: new Float32Array(4 * SIDE * SIDE).fill(2) }
    case 'decoder':
      return { noise: new Float32Array(2 * 8 * SIDE * SIDE).fill(0.1) }
    case 'movqDecoder':
      return { image: new Float32Array(3 * SIZE * SIZE).fill(0.6) }
  }
}

async function writeFloats(file: string, value: number): Promise<void> {
  await writeFile(
    file,
    Buffer.from(new Float32Array(EMBEDDING).fill(value).buffer),
  )
}

describe('GenerativeFillEngine (AI tools decisions 99 to 106)', () => {
  let root = ''
  let graphs: FakeGraphs
  let paths: GenerativeFillModelPaths

  function engine(
    options: Partial<
      ConstructorParameters<typeof GenerativeFillEngine>[0]
    > = {},
  ): GenerativeFillEngine {
    return new GenerativeFillEngine({
      modelsRoot: root,
      device: 'webgpu',
      models: [MODEL],
      install: async () => paths,
      loadGraph: graphs.load,
      freeGpuBytes: async () => 10 * GIB,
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

  async function settings(
    box = { left: 10, top: 10, width: 4, height: 4 },
    seed = 7,
  ): Promise<GenerativeFillSettings> {
    const greys = new Uint8Array(box.width * box.height).fill(255)
    return {
      model: MODEL.name,
      area: { ...box, png: await storedAreaPng(greys, box.width, box.height) },
      prompt: 'a b',
      seed,
    }
  }

  async function fill(
    run: GenerativeFillEngine,
    fillSettings: GenerativeFillSettings,
    onProgress: (fraction: number) => void = () => {},
    onCpu: (reason: CpuReason) => void = () => {},
  ): Promise<string> {
    const output = path.join(root, 'out.png')
    await run.run(
      {
        tool: AiToolId.GenerativeFill,
        settings: fillSettings,
        requests: [{ id: 'a', input: await picture(32, 32), output }],
      },
      onProgress,
      onCpu,
    ).result
    return output
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'generative-fill-engine-'))
    graphs = new FakeGraphs()
    paths = {
      vocab: path.join(root, 'vocab.json'),
      merges: path.join(root, 'merges.txt'),
      textEncoder: path.join(root, 'prior_text.onnx'),
      prior: path.join(root, 'prior.onnx'),
      clipMean: path.join(root, 'mean.f32'),
      clipStd: path.join(root, 'std.f32'),
      blankEmbedding: path.join(root, 'blank.f32'),
      decoder: path.join(root, 'unet.onnx'),
      movqEncoder: path.join(root, 'movq_encoder.onnx'),
      movqDecoder: path.join(root, 'movq_decoder.onnx'),
    }
    await writeFile(paths.vocab, JSON.stringify(VOCAB))
    await writeFile(paths.merges, '#version: 0.2\n')
    await writeFloats(paths.clipMean, 10)
    await writeFloats(paths.clipStd, 2)
    await writeFloats(paths.blankEmbedding, -3)
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('fills a square crop around the area and writes it as RGBA, opaque only where the area is (decision 102)', async () => {
    const output = await fill(engine(), await settings())
    const { data, info } = await sharp(output)
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect([info.width, info.height, info.channels]).toEqual([SIZE, SIZE, 4])
    expect([...data.subarray(0, 4)]).toEqual([204, 204, 204, 0])
    const inside = (8 * SIZE + 8) * 4
    expect([...data.subarray(inside, inside + 4)]).toEqual([204, 204, 204, 255])
  })

  it('loads one graph at a time, freeing each before the next, with MoVQ on the CPU and the rest on the GPU (decisions 101 and 106)', async () => {
    await fill(engine(), await settings())
    expect(graphs.events).toEqual([
      'load textEncoder on webgpu',
      'free textEncoder',
      'load prior on webgpu',
      'free prior',
      'load movqEncoder on cpu',
      'free movqEncoder',
      'load decoder on webgpu',
      'free decoder',
      'load movqDecoder on cpu',
      'free movqDecoder',
    ])
    expect(graphs.mostLoaded).toBe(1)
  })

  it("reads the prompt and the empty prompt with CLIP's tokenizer, the text encoder seeing every token and the prior only the text", async () => {
    await fill(engine(), await settings())
    const [text] = graphs.calls.filter(({ graph }) => graph === 'textEncoder')
    expect([...(text?.feeds.input_ids?.data ?? [])]).toEqual([
      0n,
      2n,
      3n,
      1n,
      1n,
      1n,
      0n,
      1n,
      1n,
      1n,
      1n,
      1n,
    ])
    expect(text?.feeds.input_ids?.dims).toEqual([2, TOKENS])
    expect([...(text?.feeds.attention_mask?.data ?? [])]).toEqual(
      new Array(12).fill(1n),
    )
    const [prior] = graphs.calls.filter(({ graph }) => graph === 'prior')
    expect(prior?.feeds.attention_mask?.type).toBe('bool')
    expect([...(prior?.feeds.attention_mask?.data ?? [])]).toEqual([
      1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0,
    ])
    expect(prior?.feeds.encoder_hidden_states?.dims).toEqual([
      2,
      TOKENS,
      HIDDEN,
    ])
  })

  it('runs the prior and the UNet for their steps, both halves of each batch, with the blank embedding as the negative (decision 103)', async () => {
    await fill(engine(), await settings())
    const priors = graphs.calls.filter(({ graph }) => graph === 'prior')
    const unets = graphs.calls.filter(({ graph }) => graph === 'decoder')
    expect(priors).toHaveLength(PRIOR_STEPS)
    expect(unets).toHaveLength(DECODER_STEPS)
    expect([...(priors[0]?.feeds.timestep?.data ?? [])]).toEqual([999n, 999n])
    expect([...(unets.at(-1)?.feeds.timestep?.data ?? [])]).toEqual([1n, 1n])
    const sample = unets[0]?.feeds.sample
    expect(sample?.dims).toEqual([2, 9, SIDE, SIDE])
    const embeds = unets[0]?.feeds.image_embeds
    expect(embeds?.dims).toEqual([2, EMBEDDING])
    expect([...(embeds?.data ?? [])].slice(EMBEDDING)).toEqual(
      new Array(EMBEDDING).fill(-3),
    )
  })

  it('gives the same fill for the same seed and another for another seed (decision 104)', async () => {
    const firstNoise = async (seed: number): Promise<number[]> => {
      graphs = new FakeGraphs()
      await fill(engine(), await settings(undefined, seed))
      const prior = graphs.calls.find(({ graph }) => graph === 'prior')
      return [...floats(prior?.feeds ?? {}, 'hidden_states')]
    }
    const seven = await firstNoise(7)
    expect(await firstNoise(7)).toEqual(seven)
    expect(await firstNoise(8)).not.toEqual(seven)
  })

  it('reports progress over the steps, ending at 1', async () => {
    const fractions: number[] = []
    await fill(engine(), await settings(), (fraction) =>
      fractions.push(fraction),
    )
    expect(fractions.length).toBeGreaterThan(DECODER_STEPS)
    for (const [index, fraction] of fractions.entries())
      expect(fraction).toBeGreaterThanOrEqual(fractions[index - 1] ?? 0)
    expect(fractions.at(-1)).toBe(1)
  })

  it('runs a graph on the CPU when the free graphics memory is less than it needs, and says so', async () => {
    const reasons: CpuReason[] = []
    await fill(
      engine({ freeGpuBytes: async () => 2 * GIB }),
      await settings(),
      () => {},
      (reason) => reasons.push(reason),
    )
    expect(graphs.events).toContain('load textEncoder on webgpu')
    expect(graphs.events).toContain('load prior on webgpu')
    expect(graphs.events).toContain('load decoder on cpu')
    expect(reasons).toEqual([CpuReason.NoRoom])
  })

  it('runs a graph again on the CPU when the GPU runs out of memory', async () => {
    graphs.failOnGpu.decoder = new Error(
      'Failed to allocate memory for the buffer: out of memory',
    )
    const reasons: CpuReason[] = []
    await fill(
      engine(),
      await settings(),
      () => {},
      (reason) => reasons.push(reason),
    )
    expect(graphs.events).toContain('load decoder on cpu')
    expect(reasons).toEqual([CpuReason.RanOut])
    expect(graphs.loaded.size).toBe(0)
  })

  it('runs everything on the CPU on a server that runs on the CPU', async () => {
    await fill(engine({ device: 'cpu' }), await settings())
    expect(graphs.events.filter((event) => event.includes('webgpu'))).toEqual(
      [],
    )
  })

  it('stops between steps when cancelled, freeing the graph', async () => {
    const run = engine()
    const running = run.run(
      {
        tool: AiToolId.GenerativeFill,
        settings: await settings(),
        requests: [
          {
            id: 'a',
            input: await picture(32, 32),
            output: path.join(root, 'o.png'),
          },
        ],
      },
      () => {},
    )
    graphs.onRun = ({ graph }) => {
      if (graph === 'decoder') running.cancel()
    }
    await expect(running.result).rejects.toThrow(AiCancelledError)
    expect(
      graphs.calls.filter(({ graph }) => graph === 'decoder'),
    ).toHaveLength(1)
    expect(graphs.loaded.size).toBe(0)
  })

  it('frees the graph and says which failed when a graph fails', async () => {
    graphs.onRun = ({ graph }) => {
      if (graph === 'prior') throw new Error('bad input')
    }
    const failed = fill(engine(), await settings())
    await expect(failed).rejects.toThrow(AiEngineError)
    await expect(failed).rejects.toThrow('Generative fill failed.')
    expect(graphs.loaded.size).toBe(0)
  })

  it('refuses an area that marks nothing, other settings and an unknown model', async () => {
    const empty = await settings()
    empty.area = {
      ...empty.area,
      png: await storedAreaPng(new Uint8Array(16), 4, 4),
    }
    await expect(fill(engine(), empty)).rejects.toThrow(NOTHING_TO_FILL)
    await expect(
      fill(engine(), { ...(await settings()), model: 'other' }),
    ).rejects.toThrow(AiEngineError)
    const output = path.join(root, 'o.png')
    await expect(
      engine().run(
        {
          tool: AiToolId.GenerativeFill,
          settings: { model: MODEL.name },
          requests: [{ id: 'a', input: await picture(8, 8), output }],
        },
        () => {},
      ).result,
    ).rejects.toThrow('Those are not Generative fill settings.')
    expect(graphs.calls).toEqual([])
  })
})
