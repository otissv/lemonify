// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AiToolId, DeblurBlur } from '@/features/ai/ai-tools'
import { DeblurRunsOn, deblurModelFor } from '@/lib/ai/deblur-catalogue'
import { DenoiseRunsOn, defaultDenoiseModel } from '@/lib/ai/denoise-catalogue'
import type { DenoiseModel } from '@/lib/ai/denoise-catalogue'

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
          const output = new Float32Array(input.data.length).fill(0.5)
          return {
            output: new FakeTensor('float32', output, input.dims, 'output'),
          }
        },
        async release() {
          released.push(name)
        },
      }
    },
  },
}))

const { browserTiledModel, releaseBrowserTiledModels } = await import(
  './browser-tiled-model.ts'
)

const BASE = defaultDenoiseModel(AiToolId.Denoise, DenoiseRunsOn.Browser)
const CONTENT = 'scunet'
const TILE = 128
const MODEL: DenoiseModel = {
  ...BASE,
  name: 'tiny-scunet',
  file: {
    name: 'm.onnx',
    url: 'https://models.example/m.onnx',
    sha256: createHash('sha256').update(CONTENT).digest('hex'),
    bytes: CONTENT.length,
  },
  input: { ...BASE.input, tile: TILE },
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

describe('a square-by-square model in the browser, as Denoise and Deblur run (AI tools decisions 37, 38, 68 and 69)', () => {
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
    await releaseBrowserTiledModels()
    vi.unstubAllGlobals()
  })

  it('downloads the model once and runs the picture through it square by square, keeping its transparency', async () => {
    const downloads: number[] = []
    const tiles: number[] = []
    const pixels = picture(192, 8, 77)
    const result = await browserTiledModel(MODEL, pixels, 192, 8, {
      onDownload: (fraction) => downloads.push(fraction),
      onWork: (fraction) => tiles.push(fraction),
      signal: new AbortController().signal,
    })
    expect(fetched).toEqual(['/api/v1/ai-models/tiny-scunet/m.onnx'])
    expect(created).toEqual([CONTENT])
    expect(fed).toEqual([
      [1, 3, TILE, TILE],
      [1, 3, TILE, TILE],
    ])
    expect(result).toHaveLength(192 * 8 * 4)
    expect([...result.subarray(0, 4)]).toEqual([128, 128, 128, 77])
    expect(downloads.at(-1)).toBe(1)
    expect(tiles).toEqual([0.5, 1])
    expect(disposed.sort()).toEqual(['feed', 'feed', 'output', 'output'])
    await browserTiledModel(MODEL, pixels, 192, 8, {
      onDownload: () => {},
      onWork: () => {},
      signal: new AbortController().signal,
    })
    expect(created).toHaveLength(1)
  })

  it('stops between squares when the run is cancelled', async () => {
    const controller = new AbortController()
    await expect(
      browserTiledModel(MODEL, picture(192, 8, 255), 192, 8, {
        onDownload: () => {},
        onWork: () => controller.abort(),
        signal: controller.signal,
      }),
    ).rejects.toThrow()
    expect(fed).toHaveLength(1)
  })

  it("keeps Deblur's two models loaded side by side, each from its own file", async () => {
    const motion = deblurModelFor(DeblurBlur.Motion, DeblurRunsOn.Browser)
    const focus = deblurModelFor(DeblurBlur.Focus, DeblurRunsOn.Browser)
    for (const model of [motion, focus, motion])
      await browserTiledModel(
        { ...model, file: MODEL.file, input: { ...model.input, tile: TILE } },
        picture(4, 4, 255),
        4,
        4,
        {
          onDownload: () => {},
          onWork: () => {},
          signal: new AbortController().signal,
        },
      )
    expect(fetched).toEqual([
      `/api/v1/ai-models/${motion.name}/m.onnx`,
      `/api/v1/ai-models/${focus.name}/m.onnx`,
    ])
    expect(created).toHaveLength(2)
  })

  it('frees the model when the page goes away', async () => {
    await browserTiledModel(MODEL, picture(4, 4, 255), 4, 4, {
      onDownload: () => {},
      onWork: () => {},
      signal: new AbortController().signal,
    })
    await releaseBrowserTiledModels()
    expect(released).toEqual([CONTENT])
  })
})
