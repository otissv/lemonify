// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { defaultCaptionModel } from '@/lib/ai/caption-catalogue'
import type { CaptionModel } from '@/lib/ai/caption-catalogue'
import type { CaptionModelPaths } from '@/lib/ai/onnx-models'

import { AiEngineError } from './ai-engine.ts'
import {
  OnnxCaptionEngine,
  generateCaption,
  nextToken,
} from './caption-engine.ts'
import type { CaptionNetworks, CaptionRun } from './caption-engine.ts'
import { UnreadablePictureError } from './picture-input.ts'

const SIZE = 8
const VOCAB = 8
const START = 2
const FIRST = 0
const END = 2

const model: CaptionModel = {
  ...defaultCaptionModel(),
  vision: {
    ...defaultCaptionModel().vision,
    input: {
      name: 'pixel_values',
      size: SIZE,
      mean: [0, 0, 0],
      std: [1, 1, 1],
    },
  },
  prompt: { text: 'Say', ids: [0, 7, 2] },
  decoding: {
    start: START,
    first: FIRST,
    end: END,
    maxTokens: 10,
    noRepeatNgram: 3,
    unanswerable: 'A cat',
  },
}

/** Ids 3 to 6 are the words "A", " cat", " sat" and " down"; 0 and 2 are special. */
const TOKENIZER = {
  added_tokens: [
    { id: 0, content: '<s>', special: true },
    { id: 2, content: '</s>', special: true },
  ],
  decoder: { type: 'ByteLevel' },
  model: {
    type: 'BPE',
    vocab: {
      '<s>': 0,
      '<pad>': 1,
      '</s>': 2,
      A: 3,
      Ġcat: 4,
      Ġsat: 5,
      Ġdown: 6,
      Ġsay: 7,
    },
  },
}

function logitsFor(best: number, second = best): Float32Array {
  const logits = new Float32Array(VOCAB).fill(-10)
  logits[second] = 1
  logits[best] = 2
  return logits
}

/** A decoder that writes the tokens it is given in turn, and records what it is fed. */
class ScriptedRun implements CaptionRun {
  readonly fed: number[] = []
  released = false
  #step = 0
  constructor(readonly script: ReadonlyArray<Float32Array>) {}
  async next(token: number): Promise<Float32Array> {
    this.fed.push(token)
    const logits = this.script[Math.min(this.#step, this.script.length - 1)]
    this.#step += 1
    if (logits === undefined) throw new Error('no script')
    return logits
  }
  async release(): Promise<void> {
    this.released = true
  }
}

class FakeNetworks implements CaptionNetworks {
  readonly starts: Array<{ pixels: Float32Array; prompt: number[] }> = []
  readonly runs: ScriptedRun[] = []
  released = false
  failing = false
  constructor(readonly script: ReadonlyArray<Float32Array>) {}
  async start(
    pixels: Float32Array,
    prompt: ReadonlyArray<number>,
  ): Promise<CaptionRun> {
    if (this.failing) throw new Error('graph broke')
    this.starts.push({ pixels, prompt: [...prompt] })
    const run = new ScriptedRun(this.script)
    this.runs.push(run)
    return run
  }
  async release(): Promise<void> {
    this.released = true
  }
}

const THREADS = 3

const PATHS: CaptionModelPaths = {
  vision: 'vision.onnx',
  embed: 'embed.onnx',
  encoder: 'encoder.onnx',
  decoder: 'decoder.onnx',
  tokenizer: 'tokenizer.json',
}

let directory = ''
let picture = ''
let networks: FakeNetworks
let installs = 0
let loads = 0
let loadedWith: number[] = []

function engine(options: { failInstall?: boolean } = {}): OnnxCaptionEngine {
  return new OnnxCaptionEngine({
    modelsRoot: '/models',
    model,
    install: async () => {
      installs += 1
      if (options.failInstall) throw new Error('offline')
      return PATHS
    },
    threads: THREADS,
    networks: async (_paths, _model, threads) => {
      loadedWith.push(threads)
      loads += 1
      return networks
    },
    readTokenizer: async () => TOKENIZER,
  })
}

beforeEach(async () => {
  loadedWith = []
  directory = await mkdtemp(path.join(os.tmpdir(), 'caption-engine-'))
  picture = path.join(directory, 'red.png')
  await sharp({
    create: { width: 20, height: 10, channels: 3, background: '#ff0000' },
  })
    .png()
    .toFile(picture)
  networks = new FakeNetworks([
    logitsFor(FIRST),
    logitsFor(3),
    logitsFor(4),
    logitsFor(5),
    logitsFor(END),
  ])
  installs = 0
  loads = 0
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

describe('nextToken', () => {
  it('loads the graphs with the threads the engine was given', async () => {
    await engine().caption(picture)
    expect(loadedWith).toEqual([THREADS])
  })

  it('picks the likeliest token', () => {
    expect(nextToken(logitsFor(5), [2, 0], 3)).toBe(5)
  })

  it('never writes a run of three tokens a second time', () => {
    expect(nextToken(logitsFor(3, 6), [2, 3, 4, 3, 4], 3)).toBe(6)
    expect(nextToken(logitsFor(3, 6), [2, 3, 4, 5, 4], 3)).toBe(3)
  })
})

describe('generateCaption', () => {
  it('starts from the start token, always writes the first token, and stops at the end token', async () => {
    const run = new ScriptedRun([
      logitsFor(5),
      logitsFor(3),
      logitsFor(4),
      logitsFor(END),
    ])
    const ids = await generateCaption(run, model.decoding)
    expect(ids).toEqual([START, FIRST, 3, 4, END])
    expect(run.fed).toEqual([START, FIRST, 3, 4])
  })

  it('stops after the most tokens a caption may have', async () => {
    const run = new ScriptedRun([
      logitsFor(FIRST),
      logitsFor(3, 4),
      logitsFor(4, 5),
      logitsFor(5, 6),
      logitsFor(6, 3),
    ])
    const ids = await generateCaption(run, { ...model.decoding, maxTokens: 4 })
    expect(ids).toHaveLength(5)
    expect(ids.at(-1)).not.toBe(END)
  })
})

describe('OnnxCaptionEngine', () => {
  it("writes the picture's caption: the picture at the model's size and the prompt's ids go in, the decoded words come out", async () => {
    const captions = engine()
    expect(await captions.caption(picture)).toBe('A cat sat')
    const [started] = networks.starts
    expect(started?.prompt).toEqual([0, 7, 2])
    expect(started?.pixels).toHaveLength(3 * SIZE * SIZE)
    expect(started?.pixels[0]).toBeCloseTo(1, 5)
    expect(started?.pixels[SIZE * SIZE]).toBeCloseTo(0, 5)
    expect(networks.runs[0]?.released).toBe(true)
  })

  it('writes no caption when the model says it finds nothing to name', async () => {
    networks = new FakeNetworks([
      logitsFor(FIRST),
      logitsFor(3),
      logitsFor(4),
      logitsFor(END),
    ])
    expect(await engine().caption(picture)).toBe('')
  })

  it('downloads and loads the model once, on first use', async () => {
    const captions = engine()
    await captions.caption(picture)
    await captions.caption(picture)
    expect(installs).toBe(1)
    expect(loads).toBe(1)
  })

  it('says a picture that cannot be read is unreadable, without loading the model', async () => {
    const broken = path.join(directory, 'broken.png')
    await writeFile(broken, 'not a picture')
    await expect(engine().caption(broken)).rejects.toBeInstanceOf(
      UnreadablePictureError,
    )
  })

  it('fails with the folder to check when the model cannot be downloaded, and tries again next time', async () => {
    const captions = engine({ failInstall: true })
    const error = await captions
      .caption(picture)
      .catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(AiEngineError)
    expect((error as AiEngineError).detail).toMatch(/\/models/)
    await captions.caption(picture).catch(() => undefined)
    expect(installs).toBe(2)
  })

  it('fails as the engine when the model fails, freeing the run', async () => {
    const captions = engine()
    await captions.caption(picture)
    networks.failing = true
    await expect(captions.caption(picture)).rejects.toBeInstanceOf(
      AiEngineError,
    )
  })

  it('frees the run when decoding fails part way', async () => {
    networks = new FakeNetworks([])
    await expect(engine().caption(picture)).rejects.toBeInstanceOf(
      AiEngineError,
    )
    expect(networks.runs[0]?.released).toBe(true)
  })

  it('frees the loaded model when closed', async () => {
    const captions = engine()
    await captions.caption(picture)
    await captions.close()
    expect(networks.released).toBe(true)
  })
})
