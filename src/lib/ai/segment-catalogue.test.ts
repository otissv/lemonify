// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { ModelChecksumError } from '@/lib/images/errors'
import {
  defaultSegmentModel,
  findSegmentModel,
  segmentModelFile,
  segmentModelManifest,
} from './segment-catalogue.ts'
import type { SegmentModel } from './segment-catalogue.ts'
import { installSegmentModel } from './onnx-models.ts'

function pinned(name: string, content: string) {
  const bytes = Buffer.from(content)
  return {
    name,
    url: `https://models.example/${name}`,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.byteLength,
  }
}

const COMMIT = '/814a066640debee5a91e70aa401fb8e17e030503/'

describe('the segmentation model catalogue (AI tools decision 12)', () => {
  it('pins SAM 2.1 tiny for Click to select: its fp16 encoder and decoder with their weights, and its licence file', () => {
    const model = defaultSegmentModel(AiToolId.ClickSelect)
    expect(model.name).toBe('sam2.1-hiera-tiny')
    for (const file of [
      model.encoder.graph,
      model.encoder.weights,
      model.decoder.graph,
      model.decoder.weights,
    ]) {
      expect(file.url).toContain(COMMIT)
      expect(file.sha256).toMatch(/^[0-9a-f]{64}$/)
    }
    expect(model.encoder.weights.name).toBe(`${model.encoder.graph.name}_data`)
    expect(model.decoder.weights.name).toBe(`${model.decoder.graph.name}_data`)
    expect(model.licence.name).toBe('Apache-2.0')
    expect(model.licenceFile.url).toContain('/facebookresearch/sam2/')
    expect(model.input).toEqual({
      size: 1024,
      mean: [0.485, 0.456, 0.406],
      std: [0.229, 0.224, 0.225],
    })
  })

  it('finds a model by name, and none of another tool', () => {
    const model = defaultSegmentModel(AiToolId.ClickSelect)
    expect(findSegmentModel(AiToolId.ClickSelect, model.name)).toBe(model)
    expect(findSegmentModel(AiToolId.ClickSelect, 'nope')).toBeUndefined()
    expect(
      findSegmentModel(AiToolId.RemoveBackground, model.name),
    ).toBeUndefined()
    expect(() => defaultSegmentModel(AiToolId.Upscale)).toThrow(RangeError)
  })

  it("names each of a model's files, and nothing else, as one the browser may fetch", () => {
    const model = defaultSegmentModel(AiToolId.ClickSelect)
    expect(segmentModelFile(model, model.decoder.weights.name)).toBe(
      model.decoder.weights,
    )
    expect(segmentModelFile(model, model.licenceFile.name)).toBeUndefined()
    expect(segmentModelFile(model, '../secret')).toBeUndefined()
  })
})

describe('installSegmentModel', () => {
  let root = ''
  const base = segmentModelManifest().models[0]
  if (base === undefined)
    throw new Error('The catalogue has no segmentation model.')
  const model: SegmentModel = {
    ...base,
    directory: 'demo',
    encoder: {
      ...base.encoder,
      graph: pinned('e.onnx', 'eg'),
      weights: pinned('e.onnx_data', 'ew'),
    },
    decoder: {
      ...base.decoder,
      graph: pinned('d.onnx', 'dg'),
      weights: pinned('d.onnx_data', 'dw'),
    },
    licenceFile: pinned('LICENSE', 'Apache'),
  }
  const contents: Record<string, string> = {
    'e.onnx': 'eg',
    'e.onnx_data': 'ew',
    'd.onnx': 'dg',
    'd.onnx_data': 'dw',
    LICENSE: 'Apache',
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'segment-models-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it("downloads the graphs, their weights beside them and the licence once, and gives the graphs' paths", async () => {
    const asked: string[] = []
    const fetcher = async (url: string): Promise<Response> => {
      asked.push(url)
      return new Response(contents[path.basename(url)])
    }
    const files = await installSegmentModel(root, model, fetcher)
    expect(files).toEqual({
      encoder: path.join(root, 'demo', 'e.onnx'),
      decoder: path.join(root, 'demo', 'd.onnx'),
    })
    expect(await readFile(path.join(root, 'demo', 'd.onnx_data'), 'utf8')).toBe(
      'dw',
    )
    expect(await readFile(path.join(root, 'demo', 'LICENSE'), 'utf8')).toBe(
      'Apache',
    )
    await installSegmentModel(root, model, fetcher)
    expect(asked).toHaveLength(5)
  })

  it('refuses a download whose fingerprint does not match', async () => {
    await expect(
      installSegmentModel(root, model, async () => new Response('tampered')),
    ).rejects.toThrow(ModelChecksumError)
  })
})
