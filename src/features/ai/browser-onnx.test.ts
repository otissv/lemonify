// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  BrowserModelError,
  MODEL_CACHE,
  MODEL_CACHE_PART_BYTES,
  browserModelAddress,
  cachedModelFile,
  modelCachePartAddress,
} from '@/features/ai/browser-onnx'
import type { BrowserModelFile } from '@/features/ai/browser-onnx'
import { onnxModelManifest } from '@/lib/ai/onnx-catalogue'

vi.mock('onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url', () => ({
  default: '/ort.wasm',
}))

const WEIGHTS = new TextEncoder().encode('weights')

function fingerprint(data: ArrayBuffer | Uint8Array): string {
  return createHash('sha256').update(new Uint8Array(data)).digest('hex')
}

function modelOf(content: Uint8Array): BrowserModelFile {
  const model = onnxModelManifest().models[0]
  if (model === undefined) throw new Error('The catalogue has no model.')
  return {
    model: model.name,
    description: model.description,
    file: {
      name: 'model.onnx',
      url: 'https://models.example/model.onnx',
      sha256: createHash('sha256').update(content).digest('hex'),
      bytes: content.byteLength,
    },
  }
}

/** Cache Storage as the browser has it, in memory. */
class MemoryCache {
  readonly entries = new Map<string, ArrayBuffer>()
  async match(url: string): Promise<Response | undefined> {
    const kept = this.entries.get(url)
    return kept === undefined ? undefined : new Response(kept)
  }
  refuseAbove = Number.POSITIVE_INFINITY
  async put(url: string, response: Response): Promise<void> {
    const data = await response.arrayBuffer()
    if (data.byteLength > this.refuseAbove)
      throw new DOMException('Unexpected internal error.', 'UnknownError')
    this.entries.set(url, data)
  }
  async delete(url: string): Promise<boolean> {
    return this.entries.delete(url)
  }
}

describe('cachedModelFile', () => {
  let cache: MemoryCache
  let opened: string[]
  let fetched: string[]

  beforeEach(() => {
    cache = new MemoryCache()
    opened = []
    fetched = []
    vi.stubGlobal('caches', {
      open: async (name: string) => {
        opened.push(name)
        return cache
      },
    })
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url)
      return new Response(WEIGHTS)
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('downloads the model the first time, checks it and keeps it in this browser', async () => {
    const model = modelOf(WEIGHTS)
    const seen: number[] = []
    const file = await cachedModelFile(model, (fraction) => seen.push(fraction))
    expect(new Uint8Array(file)).toEqual(WEIGHTS)
    expect(opened).toEqual([MODEL_CACHE])
    expect(fetched).toEqual([`/api/v1/ai-models/${model.model}/model.onnx`])
    expect([...cache.entries.keys()]).toEqual([
      modelCachePartAddress(model.model, model.file.name, 0),
    ])
    expect(seen.at(-1)).toBe(1)
    await cachedModelFile(model, () => {})
    expect(fetched).toHaveLength(1)
  })

  it('refuses a download that does not match its fingerprint, and keeps nothing', async () => {
    const model = modelOf(new TextEncoder().encode('other'))
    await expect(cachedModelFile(model, () => {})).rejects.toThrow(
      BrowserModelError,
    )
    expect(cache.entries.size).toBe(0)
  })

  it('downloads again when the kept copy no longer matches', async () => {
    const model = modelOf(WEIGHTS)
    cache.entries.set(
      modelCachePartAddress(model.model, model.file.name, 0),
      new TextEncoder().encode('broken').buffer,
    )
    const file = await cachedModelFile(model, () => {})
    expect(new Uint8Array(file)).toEqual(WEIGHTS)
    expect(fetched).toHaveLength(1)
  })

  describe('a model larger than one cache entry may be', () => {
    const LARGE = new Uint8Array(MODEL_CACHE_PART_BYTES * 2 + 7)
    LARGE[0] = 1
    LARGE[MODEL_CACHE_PART_BYTES] = 2
    LARGE[LARGE.byteLength - 1] = 3

    beforeEach(() => {
      cache.refuseAbove = MODEL_CACHE_PART_BYTES
      vi.stubGlobal('fetch', async (url: string) => {
        fetched.push(url)
        return new Response(LARGE)
      })
    })

    it('keeps it in parts no larger than one entry, and reads it back whole without downloading again', async () => {
      const model = modelOf(LARGE)
      await cachedModelFile(model, () => {})
      const sizes = [...cache.entries.values()].map((part) => part.byteLength)
      expect(sizes).toEqual([MODEL_CACHE_PART_BYTES, MODEL_CACHE_PART_BYTES, 7])
      const again = await cachedModelFile(model, () => {})
      expect(fingerprint(again)).toBe(fingerprint(LARGE))
      expect(fetched).toHaveLength(1)
    })

    it('downloads it again when a part has gone', async () => {
      const model = modelOf(LARGE)
      await cachedModelFile(model, () => {})
      cache.entries.delete(
        modelCachePartAddress(model.model, model.file.name, 1),
      )
      const again = await cachedModelFile(model, () => {})
      expect(fingerprint(again)).toBe(fingerprint(LARGE))
      expect(fetched).toHaveLength(2)
      expect(cache.entries.size).toBe(3)
    })

    it('says so in plain words and keeps no parts when this browser will not keep it', async () => {
      cache.refuseAbove = 7
      const model = modelOf(LARGE)
      await expect(cachedModelFile(model, () => {})).rejects.toThrow(
        new BrowserModelError(
          `${model.description} could not be kept in this browser's storage.`,
        ),
      )
      expect(cache.entries.size).toBe(0)
    })
  })

  it('names the model and the file in the address, each escaped', () => {
    expect(browserModelAddress('sam2.1 tiny', 'a/b.onnx_data')).toBe(
      '/api/v1/ai-models/sam2.1%20tiny/a%2Fb.onnx_data',
    )
    expect(modelCachePartAddress('sam2.1 tiny', 'a/b.onnx_data', 2)).toBe(
      '/api/v1/ai-models/sam2.1%20tiny/a%2Fb.onnx_data?part=2',
    )
  })

  it('says so in plain words when the download fails', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }))
    await expect(cachedModelFile(modelOf(WEIGHTS), () => {})).rejects.toThrow(
      /could not be downloaded \(the server answered 503\)/,
    )
  })
})
