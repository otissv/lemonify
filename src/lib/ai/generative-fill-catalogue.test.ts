// @vitest-environment node
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  defaultGenerativeFillModel,
  findGenerativeFillModel,
  generativeFillModelFiles,
} from './generative-fill-catalogue'
import type { GenerativeFillModel } from './generative-fill-catalogue'
import { ModelChecksumError } from '@/lib/images/errors'
import { installGenerativeFillModel } from './onnx-models.ts'

const RELEASE =
  'https://github.com/otissv/lemonify/releases/download/models-kandinsky-1/'
/** The UNet graph repaired for WebGPU (decision 108). */
const REPAIRED =
  'https://github.com/otissv/lemonify/releases/download/models-kandinsky-2/'
const TOKENIZER =
  'https://huggingface.co/kandinsky-community/kandinsky-2-2-prior/resolve/9fc51ad5732afc5d031724219d22e6c42179c5a8/tokenizer/'

const MIB = 1024 * 1024

describe('the generative fill catalogue (AI tools decisions 99 to 108)', () => {
  it('pins Kandinsky 2.2 inpaint from the models-kandinsky-1 release by SHA-256, with its Apache-2.0 licence file', () => {
    const model = defaultGenerativeFillModel()
    expect(model.name).toBe('kandinsky-2-2')
    expect(model.tool).toBe(AiToolId.GenerativeFill)
    expect(model.prior.graph.url).toBe(`${RELEASE}prior.onnx`)
    expect(model.licenceFile).toEqual({
      name: 'LICENSE',
      url: `${RELEASE}LICENSE`,
      sha256:
        'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4',
      bytes: 11357,
    })
    expect(model.licence.name).toBe('Apache-2.0')
  })

  it('pins the UNet graph repaired for WebGPU from the models-kandinsky-2 release, over the weights of models-kandinsky-1 (decision 108)', () => {
    const { graph, weights } = defaultGenerativeFillModel().decoder
    expect(graph).toEqual({
      name: 'unet.onnx',
      url: `${REPAIRED}unet.onnx`,
      sha256:
        '26a06bd8b5fc48ff786b8ed301eba25d26df5d8683bb04416feca20dc4d1ab4d',
      bytes: 1429388,
    })
    expect(weights.map(({ url }) => url)).toEqual([
      `${RELEASE}unet.onnx.data-1`,
      `${RELEASE}unet.onnx.data-2`,
    ])
  })

  it("splits the UNet's weights into two files under GitHub's 2 GiB limit per asset (decision 107)", () => {
    const { weights } = defaultGenerativeFillModel().decoder
    expect(weights.map(({ name }) => name)).toEqual([
      'unet.onnx.data-1',
      'unet.onnx.data-2',
    ])
    for (const file of weights) expect(file.bytes).toBeLessThan(2 ** 31)
  })

  it("pins the prior's CLIP tokenizer at the prior's commit 9fc51ad, 77 tokens long", () => {
    const { tokenizer } = defaultGenerativeFillModel()
    expect(tokenizer.vocab.url).toBe(`${TOKENIZER}vocab.json`)
    expect(tokenizer.merges.url).toBe(`${TOKENIZER}merges.txt`)
    expect(tokenizer.length).toBe(77)
  })

  it('runs 25 prior steps and 50 decoder steps with guidance 4, on a 768 square crop (decisions 102 and 103)', () => {
    const { prior, decoder, crop } = defaultGenerativeFillModel()
    expect([prior.steps, prior.guidance]).toEqual([25, 4])
    expect([decoder.steps, decoder.guidance]).toEqual([50, 4])
    expect(crop).toEqual({ size: 768, minimum: 384, latentScale: 8 })
  })

  it('needs the 6,220 MiB measured for the UNet, the largest graph (decision 101)', () => {
    const model = defaultGenerativeFillModel()
    expect(model.decoder.gpuBytes).toBe(6220 * MIB)
    expect(model.textEncoder.gpuBytes).toBeLessThan(model.decoder.gpuBytes)
    expect(model.prior.gpuBytes).toBeLessThan(model.decoder.gpuBytes)
  })

  it('lists every file once, each with its own name, so they share one folder', () => {
    const files = generativeFillModelFiles(defaultGenerativeFillModel())
    const names = files.map(({ name }) => name)
    expect(new Set(names).size).toBe(names.length)
    expect(names).toEqual([
      'vocab.json',
      'merges.txt',
      'prior_text.onnx',
      'prior_text.onnx.data',
      'prior.onnx',
      'prior.onnx.data',
      'clip_mean.f32',
      'clip_std.f32',
      'zero_embed.f32',
      'unet.onnx',
      'unet.onnx.data-1',
      'unet.onnx.data-2',
      'movq_encoder.onnx',
      'movq_decoder.onnx',
      'LICENSE',
    ])
  })

  it('finds a model by name, and nothing for another name', () => {
    expect(findGenerativeFillModel('kandinsky-2-2')?.name).toBe('kandinsky-2-2')
    expect(findGenerativeFillModel('other')).toBeUndefined()
  })
})

function pinned(name: string) {
  const bytes = Buffer.from(`content of ${name}`)
  return {
    name,
    url: `https://models.example/${name}`,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.byteLength,
  }
}

describe('installGenerativeFillModel', () => {
  let root = ''
  const real = defaultGenerativeFillModel()
  const model: GenerativeFillModel = {
    ...real,
    directory: 'demo',
    tokenizer: {
      ...real.tokenizer,
      vocab: pinned('vocab.json'),
      merges: pinned('merges.txt'),
    },
    textEncoder: {
      ...real.textEncoder,
      graph: pinned('text.onnx'),
      weights: [pinned('text.onnx.data')],
    },
    prior: {
      ...real.prior,
      graph: pinned('prior.onnx'),
      weights: [pinned('prior.onnx.data')],
      clipMean: pinned('mean.f32'),
      clipStd: pinned('std.f32'),
      blankEmbedding: pinned('blank.f32'),
    },
    decoder: {
      ...real.decoder,
      graph: pinned('unet.onnx'),
      weights: [pinned('unet.onnx.data-1'), pinned('unet.onnx.data-2')],
    },
    movqEncoder: { graph: pinned('encoder.onnx'), weights: [] },
    movqDecoder: { graph: pinned('decoder.onnx'), weights: [] },
    licenceFile: pinned('LICENSE'),
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'generative-fill-models-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('downloads every file once into one folder, checked by SHA-256, and gives where each is', async () => {
    const asked: string[] = []
    const fetcher = async (url: string): Promise<Response> => {
      asked.push(url)
      return new Response(`content of ${url.slice(url.lastIndexOf('/') + 1)}`)
    }
    const paths = await installGenerativeFillModel(root, model, fetcher)
    const folder = path.join(root, 'demo')
    expect(paths).toEqual({
      vocab: path.join(folder, 'vocab.json'),
      merges: path.join(folder, 'merges.txt'),
      textEncoder: path.join(folder, 'text.onnx'),
      prior: path.join(folder, 'prior.onnx'),
      clipMean: path.join(folder, 'mean.f32'),
      clipStd: path.join(folder, 'std.f32'),
      blankEmbedding: path.join(folder, 'blank.f32'),
      decoder: path.join(folder, 'unet.onnx'),
      movqEncoder: path.join(folder, 'encoder.onnx'),
      movqDecoder: path.join(folder, 'decoder.onnx'),
    })
    expect(await readFile(path.join(folder, 'unet.onnx.data-2'), 'utf8')).toBe(
      'content of unet.onnx.data-2',
    )
    expect(asked).toHaveLength(generativeFillModelFiles(model).length)
    await installGenerativeFillModel(root, model, fetcher)
    expect(asked).toHaveLength(generativeFillModelFiles(model).length)
  })

  it('refuses a download whose fingerprint does not match', async () => {
    await expect(
      installGenerativeFillModel(
        root,
        model,
        async () => new Response('tampered'),
      ),
    ).rejects.toThrow(ModelChecksumError)
  })
})
