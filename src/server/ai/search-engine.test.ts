// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { defaultSearchModel } from '@/lib/ai/search-catalogue'
import type { SearchModel } from '@/lib/ai/search-catalogue'

import { AiEngineError } from './ai-engine.ts'
import { UnreadablePictureError } from './picture-input.ts'
import {
  OnnxSearchEngine,
  searchPictureInput,
  unitLength,
} from './search-engine.ts'
import type { SearchSession, SearchSessionFactories } from './search-engine.ts'

const DIMENSIONS = 4
const LENGTH = 6
const THREADS = 3

const model: SearchModel = { ...defaultSearchModel(), dimensions: DIMENSIONS }

/** A tokenizer with one token per letter a to c, the end token 1 and padding 0. */
const TOKENIZER = {
  padding: { strategy: { Fixed: LENGTH }, direction: 'Right', pad_id: 0 },
  truncation: null,
  added_tokens: [],
  normalizer: { type: 'Replace', pattern: { String: ' ' }, content: '▁' },
  pre_tokenizer: {
    type: 'Split',
    pattern: { String: ' ' },
    behavior: 'MergedWithPrevious',
    invert: false,
  },
  post_processor: {
    type: 'TemplateProcessing',
    single: [{ Sequence: { id: 'A' } }, { SpecialToken: { id: '<eos>' } }],
    special_tokens: { '<eos>': { ids: [1] } },
  },
  model: {
    type: 'BPE',
    dropout: null,
    unk_token: '<unk>',
    continuing_subword_prefix: null,
    end_of_word_suffix: null,
    fuse_unk: true,
    byte_fallback: false,
    ignore_merges: false,
    vocab: { '<pad>': 0, '<eos>': 1, '<unk>': 2, a: 3, b: 4, c: 5, '▁': 6 },
    merges: [],
  },
}

class FakeSession<Input> implements SearchSession<Input> {
  readonly inputs: Input[] = []
  released = false
  constructor(readonly output: Float32Array) {}
  async run(input: Input): Promise<Float32Array> {
    this.inputs.push(input)
    return this.output
  }
  async release(): Promise<void> {
    this.released = true
  }
}

function fakeSessions(
  picture = new FakeSession<Float32Array>(Float32Array.of(3, 0, 4, 0)),
  text = new FakeSession<BigInt64Array>(Float32Array.of(0, 2, 0, 0)),
) {
  const loads: string[] = []
  const threads: number[] = []
  const factories: SearchSessionFactories = {
    picture: async (file, _model, given) => {
      loads.push(file)
      threads.push(given)
      return picture
    },
    text: async (file, _model, given) => {
      loads.push(file)
      threads.push(given)
      return text
    },
  }
  return { factories, loads, threads, picture, text }
}

describe('the search engine (AI tools decisions 77 and 78)', () => {
  let directory = ''
  let redFile = ''

  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'search-engine-'))
    redFile = path.join(directory, 'red.png')
    await sharp({
      create: {
        width: 30,
        height: 10,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toFile(redFile)
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  function engine(sessions: SearchSessionFactories, installs: string[] = []) {
    return new OnnxSearchEngine({
      modelsRoot: directory,
      model,
      sessions,
      threads: THREADS,
      install: async (root) => {
        installs.push(root)
        return {
          picture: 'picture.onnx',
          text: 'text.onnx',
          tokenizer: 'tokenizer.json',
        }
      },
      readTokenizer: async () => TOKENIZER,
    })
  }

  it('gives the picture model the picture stretched to its square, from -1 to 1, as NCHW planes', async () => {
    const input = await searchPictureInput(redFile, model)
    const plane = 224 * 224
    expect(input).toHaveLength(3 * plane)
    expect(input[0]).toBeCloseTo(1)
    expect(input[plane]).toBeCloseTo(-1)
    expect(input[2 * plane + plane - 1]).toBeCloseTo(-1)
  })

  it('lays a see-through picture on white', async () => {
    const clear = path.join(directory, 'clear.png')
    await sharp({
      create: {
        width: 8,
        height: 8,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .png()
      .toFile(clear)
    const input = await searchPictureInput(clear, model)
    expect(input[0]).toBeCloseTo(1)
    expect(input[224 * 224]).toBeCloseTo(1)
  })

  it("gives a picture's numbers scaled to unit length", async () => {
    const { factories, picture } = fakeSessions()
    const numbers = await engine(factories).picture(redFile)
    expect([...numbers]).toEqual([0.6000000238418579, 0, 0.800000011920929, 0])
    expect(picture.inputs).toHaveLength(1)
  })

  it("lowercases a search text, gives the model the tokenizer's ids, and scales the numbers to unit length", async () => {
    const { factories, text } = fakeSessions()
    const numbers = await engine(factories).text('AB C')
    expect([...numbers]).toEqual([0, 1, 0, 0])
    expect([...(text.inputs[0] ?? [])]).toEqual([3n, 4n, 6n, 5n, 1n, 0n])
  })

  it('downloads the files once and loads each model once, when it is first needed', async () => {
    const { factories, loads } = fakeSessions()
    const installs: string[] = []
    const search = engine(factories, installs)
    await Promise.all([search.picture(redFile), search.picture(redFile)])
    expect(loads).toEqual(['picture.onnx'])
    await search.text('a')
    await search.text('b')
    expect(loads).toEqual(['picture.onnx', 'text.onnx'])
    expect(installs).toEqual([directory])
  })

  it('loads each model with the threads the engine was given', async () => {
    const { factories, threads } = fakeSessions()
    const search = engine(factories)
    await search.picture(redFile)
    await search.text('a')
    expect(threads).toEqual([THREADS, THREADS])
  })

  it('tries loading again after a load failed, and says search failed', async () => {
    let attempts = 0
    const { factories } = fakeSessions()
    const search = engine({
      ...factories,
      picture: async (file, used, threads) => {
        attempts += 1
        if (attempts === 1) throw new Error('out of memory')
        return factories.picture(file, used, threads)
      },
    })
    await expect(search.picture(redFile)).rejects.toThrow(
      'Search by meaning failed.',
    )
    await expect(search.picture(redFile)).resolves.toHaveLength(DIMENSIONS)
  })

  it('refuses numbers of the wrong count, or that cannot be scaled', async () => {
    const wrong = fakeSessions(new FakeSession(Float32Array.of(1, 2)))
    await expect(engine(wrong.factories).picture(redFile)).rejects.toThrow(
      AiEngineError,
    )
    expect(() => unitLength(new Float32Array(DIMENSIONS), DIMENSIONS)).toThrow(
      AiEngineError,
    )
    expect(() =>
      unitLength(Float32Array.of(1, Number.NaN, 0, 0), DIMENSIONS),
    ).toThrow(AiEngineError)
  })

  it('says a file that is not a picture cannot be read, apart from the model failing', async () => {
    const broken = path.join(directory, 'broken.png')
    await writeFile(broken, 'not a picture')
    const { factories } = fakeSessions()
    await expect(engine(factories).picture(broken)).rejects.toThrow(
      UnreadablePictureError,
    )
  })

  it('frees both models when closed', async () => {
    const { factories, picture, text } = fakeSessions()
    const search = engine(factories)
    await search.picture(redFile)
    await search.text('a')
    await search.close()
    expect(picture.released).toBe(true)
    expect(text.released).toBe(true)
  })

  it('closes without loading anything when nothing was asked', async () => {
    const { factories, loads } = fakeSessions()
    await engine(factories).close()
    expect(loads).toEqual([])
  })
})
