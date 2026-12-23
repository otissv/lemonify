// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { defaultSegmentModel } from '@/lib/ai/segment-catalogue'
import type { SegmentModel } from '@/lib/ai/segment-catalogue'
import type { PinnedFile } from '@/lib/models/pinned'

const created: Array<{ graph: string; externalData: unknown }> = []
const runs: Array<{ graph: string; feeds: string[] }> = []
const released: string[] = []
const disposed: string[] = []

class FakeTensor {
  constructor(
    readonly type: string,
    readonly data: unknown,
    readonly dims: readonly number[],
    readonly name = '',
  ) {}
  async getData(): Promise<unknown> {
    return this.data
  }
  dispose(): void {
    disposed.push(this.name)
  }
}

vi.mock('onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url', () => ({
  default: '/ort.wasm',
}))
vi.mock('onnxruntime-web/webgpu', () => ({
  env: { wasm: {}, logLevel: 'warning' },
  Tensor: FakeTensor,
  InferenceSession: {
    async create(graph: Uint8Array, options: { externalData: unknown }) {
      const name = new TextDecoder().decode(graph)
      created.push({ graph: name, externalData: options.externalData })
      return {
        async run(feeds: Record<string, unknown>) {
          runs.push({ graph: name, feeds: Object.keys(feeds).sort() })
          if (name === 'encoder')
            return {
              'image_embeddings.0': new FakeTensor(
                'float32',
                new Float32Array(1),
                [1],
                'embedding',
              ),
            }
          const masks = new Float32Array(16)
          for (let index = 0; index < 16; index += 1)
            masks[index] = index % 4 < 2 ? 30 : -30
          return {
            pred_masks: new FakeTensor(
              'float32',
              masks,
              [1, 1, 1, 4, 4],
              'masks',
            ),
            iou_scores: new FakeTensor(
              'float32',
              Float32Array.of(1),
              [1, 1, 1],
              'scores',
            ),
          }
        },
        async release() {
          released.push(name)
        },
      }
    },
  },
}))

const { browserSegment, forgetBrowserPictures, releaseBrowserSegmentModels } =
  await import('./browser-segment.ts')

function pinned(name: string, content: string): PinnedFile {
  return {
    name,
    url: `https://models.example/${name}`,
    sha256: createHash('sha256').update(content).digest('hex'),
    bytes: content.length,
  }
}

const BASE = defaultSegmentModel(AiToolId.ClickSelect)
const MODEL: SegmentModel = {
  ...BASE,
  name: 'tiny',
  encoder: {
    ...BASE.encoder,
    graph: pinned('e.onnx', 'encoder'),
    weights: pinned('e.onnx_data', 'ew'),
    outputs: ['image_embeddings.0'],
  },
  decoder: {
    ...BASE.decoder,
    graph: pinned('d.onnx', 'decoder'),
    weights: pinned('d.onnx_data', 'dw'),
  },
  input: { size: 4, mean: [0, 0, 0], std: [1, 1, 1] },
}
const CONTENTS: Record<string, string> = {
  'e.onnx': 'encoder',
  'e.onnx_data': 'ew',
  'd.onnx': 'decoder',
  'd.onnx_data': 'dw',
}

class MemoryCache {
  readonly entries = new Map<string, ArrayBuffer>()
  async match(url: string) {
    const kept = this.entries.get(url)
    return kept === undefined ? undefined : new Response(kept)
  }
  async put(url: string, response: Response) {
    this.entries.set(url, await response.arrayBuffer())
  }
  async delete(url: string) {
    return this.entries.delete(url)
  }
}

function picture(value: number): Uint8ClampedArray {
  return new Uint8ClampedArray(
    Array(16).fill([value, value, value, 255]).flat(),
  )
}

const CLICK = { points: [{ x: 1, y: 1, include: true }] }

describe('Click to select in the browser (AI tools decisions 7, 12 and 13)', () => {
  let fetched: string[]

  beforeEach(() => {
    fetched = []
    created.length = 0
    runs.length = 0
    released.length = 0
    disposed.length = 0
    vi.stubGlobal('caches', { open: async () => new MemoryCache() })
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url)
      return new Response(
        CONTENTS[decodeURIComponent(url.split('/').at(-1) ?? '')],
      )
    })
  })

  afterEach(async () => {
    await releaseBrowserSegmentModels()
    vi.unstubAllGlobals()
  })

  it("downloads the model's graphs and weights from this site, and loads each graph with its weights", async () => {
    const seen: number[] = []
    await browserSegment(MODEL, picture(100), 4, 4, CLICK, (fraction) =>
      seen.push(fraction),
    )
    expect(fetched.sort()).toEqual(
      ['d.onnx', 'd.onnx_data', 'e.onnx', 'e.onnx_data'].map(
        (name) => `/api/v1/ai-models/tiny/${name}`,
      ),
    )
    expect(created).toEqual([
      {
        graph: 'encoder',
        externalData: [
          { path: 'e.onnx_data', data: new TextEncoder().encode('ew') },
        ],
      },
      {
        graph: 'decoder',
        externalData: [
          { path: 'd.onnx_data', data: new TextEncoder().encode('dw') },
        ],
      },
    ])
    expect(seen.at(-1)).toBe(1)
  })

  it("gives greys of the picture's size from the decoder's best mask", async () => {
    const greys = await browserSegment(
      MODEL,
      picture(100),
      4,
      4,
      CLICK,
      () => {},
    )
    expect([...greys.slice(0, 4)]).toEqual([255, 255, 0, 0])
  })

  it('encodes a picture once and decodes each set of clicks on its own', async () => {
    await browserSegment(MODEL, picture(100), 4, 4, CLICK, () => {})
    await browserSegment(
      MODEL,
      picture(100),
      4,
      4,
      { points: [{ x: 3, y: 3, include: true }] },
      () => {},
    )
    expect(runs.map((run) => run.graph)).toEqual([
      'encoder',
      'decoder',
      'decoder',
    ])
    expect(runs[1]?.feeds).toEqual([
      'image_embeddings.0',
      'input_boxes',
      'input_labels',
      'input_points',
    ])
    await browserSegment(MODEL, picture(200), 4, 4, CLICK, () => {})
    expect(runs.filter((run) => run.graph === 'encoder')).toHaveLength(2)
  })

  it('frees the encoded pictures when the tool closes, and the models when the page goes', async () => {
    await browserSegment(MODEL, picture(100), 4, 4, CLICK, () => {})
    await forgetBrowserPictures()
    expect(disposed).toContain('embedding')
    await browserSegment(MODEL, picture(100), 4, 4, CLICK, () => {})
    expect(runs.filter((run) => run.graph === 'encoder')).toHaveLength(2)
    await releaseBrowserSegmentModels()
    expect(released.sort()).toEqual(['decoder', 'encoder'])
  })

  it('refuses clicks off the picture before running anything', async () => {
    await expect(
      browserSegment(
        MODEL,
        picture(100),
        4,
        4,
        { points: [{ x: 9, y: 1, include: true }] },
        () => {},
      ),
    ).rejects.toThrow(/outside/)
    expect(runs).toEqual([])
  })
})
