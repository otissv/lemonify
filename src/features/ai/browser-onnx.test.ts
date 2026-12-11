// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  BrowserModelError,
  MODEL_CACHE,
  browserModelAddress,
  cachedModelFile,
} from '@/features/ai/browser-onnx'
import type { BrowserModelFile } from '@/features/ai/browser-onnx'
import { onnxModelManifest } from '@/lib/ai/onnx-catalogue'

vi.mock('onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url', () => ({
  default: '/ort.wasm',
}))

const WEIGHTS = new TextEncoder().encode('weights')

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
  async put(url: string, response: Response): Promise<void> {
    this.entries.set(url, await response.arrayBuffer())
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
    expect(fetched).toEqual([`/api/onnx-models/${model.model}/model.onnx`])
    expect(
      cache.entries.has(browserModelAddress(model.model, model.file.name)),
    ).toBe(true)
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
      browserModelAddress(model.model, model.file.name),
      new TextEncoder().encode('broken').buffer,
    )
    const file = await cachedModelFile(model, () => {})
    expect(new Uint8Array(file)).toEqual(WEIGHTS)
    expect(fetched).toHaveLength(1)
  })

  it('names the model and the file in the address, each escaped', () => {
    expect(browserModelAddress('sam2.1 tiny', 'a/b.onnx_data')).toBe(
      '/api/onnx-models/sam2.1%20tiny/a%2Fb.onnx_data',
    )
  })

  it('says so in plain words when the download fails', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }))
    await expect(cachedModelFile(modelOf(WEIGHTS), () => {})).rejects.toThrow(
      /could not be downloaded \(the server answered 503\)/,
    )
  })
})
