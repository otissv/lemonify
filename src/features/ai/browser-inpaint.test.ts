// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { NOTHING_TO_REMOVE } from '@/features/ai/object-area'
import { defaultInpaintModel } from '@/lib/ai/inpaint-catalogue'
import type { InpaintModel } from '@/lib/ai/inpaint-catalogue'

const created: string[] = []
const fed: string[][] = []
const released: string[] = []
const disposed: string[] = []

class FakeTensor {
  constructor(
    readonly type: string,
    readonly data: unknown,
    readonly dims: readonly number[],
    readonly name = 'feed',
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
    async create(graph: Uint8Array) {
      const name = new TextDecoder().decode(graph)
      created.push(name)
      return {
        async run(feeds: Record<string, unknown>) {
          fed.push(Object.keys(feeds).sort())
          const output = new Float32Array(3 * 16)
          output.fill(40, 0, 16)
          output.fill(80, 16, 32)
          output.fill(120, 32, 48)
          return {
            output: new FakeTensor('float32', output, [1, 3, 4, 4], 'output'),
          }
        },
        async release() {
          released.push(name)
        },
      }
    },
  },
}))

const { browserInpaint, releaseBrowserInpaintModels } = await import(
  './browser-inpaint.ts'
)

const BASE = defaultInpaintModel(AiToolId.ObjectRemoval)
const CONTENT = 'lama'
const MODEL: InpaintModel = {
  ...BASE,
  name: 'tiny-lama',
  file: {
    name: 'm.onnx',
    url: 'https://models.example/m.onnx',
    sha256: createHash('sha256').update(CONTENT).digest('hex'),
    bytes: CONTENT.length,
  },
  input: { ...BASE.input, size: 4, minimum: 4 },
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

const PIXELS = new Uint8ClampedArray(Array(64).fill([200, 0, 0, 255]).flat())

function areaAt(x: number, y: number): Uint8Array {
  const greys = new Uint8Array(64)
  greys[y * 8 + x] = 255
  return greys
}

describe('Object removal in the browser (AI tools decisions 16, 17 and 20)', () => {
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
    await releaseBrowserInpaintModels()
    vi.unstubAllGlobals()
  })

  it('downloads the model from this site once and fills one crop around the area, opaque only over it', async () => {
    const seen: number[] = []
    const fill = await browserInpaint(
      MODEL,
      PIXELS,
      8,
      8,
      areaAt(5, 5),
      (fraction) => seen.push(fraction),
    )
    expect(fetched).toEqual(['/api/v1/ai-models/tiny-lama/m.onnx'])
    expect(created).toEqual([CONTENT])
    expect(fed).toEqual([['image', 'mask']])
    expect(fill).toMatchObject({ left: 4, top: 4, width: 4, height: 4 })
    expect([...fill.data.subarray(0, 4)]).toEqual([40, 80, 120, 0])
    const inside = (1 * 4 + 1) * 4
    expect([...fill.data.subarray(inside, inside + 4)]).toEqual([
      40, 80, 120, 255,
    ])
    expect(seen.at(-1)).toBe(1)
    await browserInpaint(MODEL, PIXELS, 8, 8, areaAt(1, 1), () => {})
    expect(created).toHaveLength(1)
    expect(disposed.sort()).toEqual([
      'feed',
      'feed',
      'feed',
      'feed',
      'output',
      'output',
    ])
  })

  it('refuses an area that marks nothing before downloading anything', async () => {
    await expect(
      browserInpaint(MODEL, PIXELS, 8, 8, new Uint8Array(64), () => {}),
    ).rejects.toThrow(NOTHING_TO_REMOVE)
    expect(fetched).toEqual([])
  })

  it('frees the model when the page goes away', async () => {
    await browserInpaint(MODEL, PIXELS, 8, 8, areaAt(5, 5), () => {})
    await releaseBrowserInpaintModels()
    expect(released).toEqual([CONTENT])
  })
})
