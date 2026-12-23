// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FACE_TEMPLATE, detectorOutputNames } from '@/lib/ai/face-restore'
import {
  FaceRestoreRunsOn,
  defaultFaceRestoreModel,
} from '@/lib/ai/face-restore-catalogue'
import type { FaceRestoreModel } from '@/lib/ai/face-restore-catalogue'

const FACE = 16
const FINDER = 64
const OFFSET = 20
const created: string[] = []
const asked: string[][] = []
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

function findings(): Record<string, FakeTensor> {
  const outputs: Record<string, FakeTensor> = {}
  for (const name of detectorOutputNames()) {
    const [kind, strideText] = name.split('_')
    const anchors = (FINDER / Number(strideText)) ** 2
    const width = { cls: 1, obj: 1, bbox: 4, kps: 10 }[kind ?? 'cls'] ?? 1
    outputs[name] = new FakeTensor(
      'float32',
      new Float32Array(anchors * width),
      [1, anchors, width],
      name,
    )
  }
  ;(outputs.cls_32 as FakeTensor).data[0] = 1
  ;(outputs.obj_32 as FakeTensor).data[0] = 1
  ;(outputs.bbox_32 as FakeTensor).data.set([
    0.9,
    0.9,
    Math.log(0.5),
    Math.log(0.5),
  ])
  for (const [mark, point] of FACE_TEMPLATE.entries()) {
    ;(outputs.kps_32 as FakeTensor).data[mark * 2] =
      ((point.x * FACE) / 512 + OFFSET) / 32
    ;(outputs.kps_32 as FakeTensor).data[mark * 2 + 1] =
      ((point.y * FACE) / 512 + OFFSET) / 32
  }
  return outputs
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
        async run(feeds: Record<string, FakeTensor>, fetches: string[]) {
          if (feeds.input === undefined) throw new Error('no input')
          asked.push(fetches)
          if (name === 'yunet') return findings()
          return {
            '2701': new FakeTensor(
              'float32',
              new Float32Array(feeds.input.data.length).fill(1),
              feeds.input.dims,
              '2701',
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

const { browserFaceRestore, releaseBrowserFaceRestoreModels } = await import(
  './browser-face-restore.ts'
)

function pinned(name: string, content: string) {
  return {
    name,
    url: `https://models.example/${name}`,
    sha256: createHash('sha256').update(content).digest('hex'),
    bytes: content.length,
  }
}

const BASE = defaultFaceRestoreModel(FaceRestoreRunsOn.Browser)
const MODEL: FaceRestoreModel = {
  ...BASE,
  name: 'tiny-faces',
  file: pinned('r.onnx', 'restoreformer'),
  input: { ...BASE.input, size: FACE },
  detector: {
    ...BASE.detector,
    file: pinned('y.onnx', 'yunet'),
    input: { ...BASE.detector.input, size: FINDER },
  },
}
const CONTENT: Record<string, string> = {
  'r.onnx': 'restoreformer',
  'y.onnx': 'yunet',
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

function grey(alpha: number): Uint8Array {
  const pixels = new Uint8Array(64 * 64 * 4)
  for (let at = 0; at < 64 * 64; at += 1)
    pixels.set([100, 100, 100, alpha], at * 4)
  return pixels
}

describe('Face restoration in the browser (AI tools decision 44)', () => {
  let fetched: string[]

  beforeEach(() => {
    fetched = []
    created.length = 0
    asked.length = 0
    released.length = 0
    disposed.length = 0
    vi.stubGlobal('caches', { open: async () => new MemoryCache() })
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url)
      return new Response(CONTENT[url.split('/').at(-1) ?? ''])
    })
  })

  afterEach(async () => {
    await releaseBrowserFaceRestoreModels()
    vi.unstubAllGlobals()
  })

  it('downloads both models once, finds the face and blends the restored face back as the server does, keeping the transparency', async () => {
    const downloads: number[] = []
    const work: number[] = []
    const result = await browserFaceRestore(MODEL, grey(77), 64, 64, 100, {
      onDownload: (fraction) => downloads.push(fraction),
      onWork: (fraction) => work.push(fraction),
      signal: new AbortController().signal,
    })
    expect(fetched.sort()).toEqual([
      '/api/v1/ai-models/tiny-faces/r.onnx',
      '/api/v1/ai-models/tiny-faces/y.onnx',
    ])
    expect(created.sort()).toEqual(['restoreformer', 'yunet'])
    expect(asked).toEqual([detectorOutputNames(), ['2701']])
    const centre = ((OFFSET + 8) * 64 + OFFSET + 8) * 4
    expect([...result.subarray(centre, centre + 4)]).toEqual([
      255, 255, 255, 77,
    ])
    expect([...result.subarray(0, 4)]).toEqual([100, 100, 100, 77])
    expect(downloads.at(-1)).toBe(1)
    expect(work.at(-1)).toBe(1)
    expect(disposed).toHaveLength(2 + detectorOutputNames().length + 1)
    await browserFaceRestore(MODEL, grey(255), 64, 64, 100, {
      onDownload: () => {},
      onWork: () => {},
      signal: new AbortController().signal,
    })
    expect(created).toHaveLength(2)
  })

  it('mixes by Strength', async () => {
    const result = await browserFaceRestore(MODEL, grey(255), 64, 64, 50, {
      onDownload: () => {},
      onWork: () => {},
      signal: new AbortController().signal,
    })
    const centre = ((OFFSET + 8) * 64 + OFFSET + 8) * 4
    expect([...result.subarray(centre, centre + 3)]).toEqual([178, 178, 178])
  })

  it('stops before the next face once the run is cancelled', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(
      browserFaceRestore(MODEL, grey(255), 64, 64, 100, {
        onDownload: () => {},
        onWork: () => {},
        signal: controller.signal,
      }),
    ).rejects.toThrow()
    expect(asked.flat()).not.toContain('2701')
  })

  it('frees both models when the page goes away', async () => {
    await browserFaceRestore(MODEL, grey(255), 64, 64, 100, {
      onDownload: () => {},
      onWork: () => {},
      signal: new AbortController().signal,
    })
    await releaseBrowserFaceRestoreModels()
    expect(released.sort()).toEqual(['restoreformer', 'yunet'])
  })
})
