// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  ColouriseRunsOn,
  defaultColouriseModel,
} from '@/lib/ai/colourise-catalogue'
import type { ColouriseModel } from '@/lib/ai/colourise-catalogue'

const A = 25
const B = 10
const created: string[] = []
const fed: number[][] = []
const released: string[] = []
const disposed: string[] = []

class FakeTensor {
  constructor(
    readonly type: string,
    readonly data: Float32Array,
    readonly dims: readonly number[],
    readonly name = 'feed',
  ) {}
  async getData(): Promise<Float32Array> {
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
    async create(graph: Uint8Array) {
      const name = new TextDecoder().decode(graph)
      created.push(name)
      return {
        async run(feeds: Record<string, FakeTensor>) {
          const input = feeds.input
          if (input === undefined) throw new Error('no input')
          fed.push([...input.dims])
          const [, , height = 0, width = 0] = input.dims
          const output = new Float32Array(2 * height * width)
          output.fill(A, 0, height * width)
          output.fill(B, height * width)
          return {
            output: new FakeTensor(
              'float32',
              output,
              [1, 2, height, width],
              'output',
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

const { browserColourise, releaseBrowserColouriseModels } = await import(
  './browser-colourise.ts'
)
const { labToSrgb, srgbToLab } = await import('@/lib/ai/colourise')

const BASE = defaultColouriseModel(AiToolId.Colourise, ColouriseRunsOn.Browser)
const CONTENT = 'ddcolor'
const SIZE = 16
const MODEL: ColouriseModel = {
  ...BASE,
  name: 'tiny-ddcolor',
  file: {
    name: 'm.onnx',
    url: 'https://models.example/m.onnx',
    sha256: createHash('sha256').update(CONTENT).digest('hex'),
    bytes: CONTENT.length,
  },
  input: { ...BASE.input, size: SIZE },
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

function picture(width: number, height: number, alpha: number): Uint8Array {
  const pixels = new Uint8Array(width * height * 4)
  for (let at = 0; at < width * height; at += 1)
    pixels.set([10, 20, 30, alpha], at * 4)
  return pixels
}

describe('Colourise in the browser (AI tools decisions 62 and 63)', () => {
  let fetched: string[]

  beforeEach(() => {
    fetched = []
    created.length = 0
    fed.length = 0
    released.length = 0
    disposed.length = 0
    vi.stubGlobal('caches', { open: async () => new MemoryCache() })
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url)
      return new Response(CONTENT)
    })
  })

  afterEach(async () => {
    await releaseBrowserColouriseModels()
    vi.unstubAllGlobals()
  })

  it("downloads the model once and colours the picture with what it gives, keeping the picture's lightness and transparency", async () => {
    const downloads: number[] = []
    const work: number[] = []
    const pixels = picture(40, 8, 77)
    const result = await browserColourise(MODEL, pixels, 40, 8, {
      onDownload: (fraction) => downloads.push(fraction),
      onWork: (fraction) => work.push(fraction),
      signal: new AbortController().signal,
    })
    expect(fetched).toEqual(['/api/v1/ai-models/tiny-ddcolor/m.onnx'])
    expect(created).toEqual([CONTENT])
    expect(fed).toEqual([[1, 3, SIZE, SIZE]])
    expect(result).toHaveLength(40 * 8 * 4)
    const [lightness] = srgbToLab(10 / 255, 20 / 255, 30 / 255)
    const expected = labToSrgb(lightness, A, B).map((value) =>
      Math.round(Math.min(1, Math.max(0, value)) * 255),
    )
    expect([...result.subarray(0, 4)]).toEqual([...expected, 77])
    expect(downloads.at(-1)).toBe(1)
    expect(work).toEqual([1])
    expect(disposed.sort()).toEqual(['feed', 'output'])
    await browserColourise(MODEL, pixels, 40, 8, {
      onDownload: () => {},
      onWork: () => {},
      signal: new AbortController().signal,
    })
    expect(created).toHaveLength(1)
  })

  it('does not run the model when the run is already cancelled', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(
      browserColourise(MODEL, picture(8, 8, 255), 8, 8, {
        onDownload: () => {},
        onWork: () => {},
        signal: controller.signal,
      }),
    ).rejects.toThrow()
    expect(fed).toHaveLength(0)
  })

  it('frees the model when the page goes away', async () => {
    await browserColourise(MODEL, picture(4, 4, 255), 4, 4, {
      onDownload: () => {},
      onWork: () => {},
      signal: new AbortController().signal,
    })
    await releaseBrowserColouriseModels()
    expect(released).toEqual([CONTENT])
  })
})
