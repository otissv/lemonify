import { describe, expect, it } from 'vitest'

import { RenderCache } from '@/features/render-engine/render-cache'
import { executeRender } from '@/features/render-engine/render-executor'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderNode } from '@/features/render-engine/render-graph'
import {
  TextureMemoryError,
  TextureSizeError,
} from '@/features/render-engine/render-engine-errors'
import { RenderProgram } from '@/features/render-engine/programs'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import { TexturePool } from '@/features/render-engine/texture-pool'
import {
  FakeRenderer,
  solidPixels,
} from '@/features/render-engine/testing/fake-renderer'

const SIZE = { width: 3, height: 2 }

function setUp(limitBytes = 1024 * 1024): {
  renderer: FakeRenderer
  pool: TexturePool
  cache: RenderCache
} {
  const renderer = new FakeRenderer()
  const pool = new TexturePool(renderer, limitBytes)
  const cache = new RenderCache(pool)
  pool.setEvictor(cache)
  return { renderer, pool, cache }
}

const RED = solidPixels(SIZE, [255, 0, 0, 128])

const NODES: ReadonlyArray<RenderNode> = [
  {
    kind: RenderNodeKind.Image,
    key: 'image',
    source: { kind: PixelSourceKind.Pixels, pixels: RED },
  },
  {
    kind: RenderNodeKind.Pass,
    key: 'copy',
    program: RenderProgram.Copy,
    inputs: ['image'],
    uniforms: [],
    ...SIZE,
  },
]

describe('executeRender', () => {
  it('uploads, runs the passes and keeps each picture by its key', async () => {
    const { renderer, pool, cache } = setUp()
    const target = executeRender(
      { nodes: NODES, target: 'copy' },
      { renderer, pool, cache },
    )
    expect(target).toMatchObject(SIZE)
    expect(cache.get('copy')).toBe(target)
    expect(cache.has('image')).toBe(true)
    expect((await renderer.readPixels(target)).data).toEqual(RED.data)
  })

  it('runs no pass for a picture already cached', () => {
    const { renderer, pool, cache } = setUp()
    executeRender({ nodes: NODES, target: 'copy' }, { renderer, pool, cache })
    const before = renderer.passes.length
    const created = renderer.created
    executeRender({ nodes: NODES, target: 'copy' }, { renderer, pool, cache })
    expect(renderer.passes.length).toBe(before)
    expect(renderer.created).toBe(created)
  })

  it('draws a pass at its own size with its uniforms', async () => {
    const { renderer, pool, cache } = setUp()
    const target = executeRender(
      {
        nodes: [
          {
            kind: RenderNodeKind.Pass,
            key: 'fill',
            program: RenderProgram.Fill,
            inputs: [],
            uniforms: [0, 1, 0, 1],
            width: 4,
            height: 1,
          },
        ],
        target: 'fill',
      },
      { renderer, pool, cache },
    )
    expect(target).toMatchObject({ width: 4, height: 1 })
    expect(Array.from((await renderer.readPixels(target)).data)).toEqual([
      0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255,
    ])
  })

  it('frees a picture of this render once nothing left in it reads it', async () => {
    const textureBytes = SIZE.width * SIZE.height * 4
    const { renderer, pool, cache } = setUp(textureBytes * 2)
    const chain: RenderNode[] = [...NODES]
    for (const [key, input] of [
      ['second', 'copy'],
      ['third', 'second'],
    ]) {
      chain.push({
        kind: RenderNodeKind.Pass,
        key,
        program: RenderProgram.Copy,
        inputs: [input],
        uniforms: [],
        ...SIZE,
      })
    }
    const target = executeRender(
      { nodes: chain, target: 'third' },
      { renderer, pool, cache },
    )
    expect(renderer.textures.size).toBe(2)
    expect(cache.has('second')).toBe(true)
    expect(cache.has('image')).toBe(false)
    expect((await renderer.readPixels(target)).data).toEqual(RED.data)
  })

  it('refuses a render that needs more memory at once than the limit, and leaves the cache usable', () => {
    const textureBytes = SIZE.width * SIZE.height * 4
    const { renderer, pool, cache } = setUp(textureBytes)
    expect(() =>
      executeRender(
        { nodes: NODES, target: 'copy' },
        { renderer, pool, cache },
      ),
    ).toThrow(TextureMemoryError)
    expect(cache.evictLeastRecent()).toBe(true)
    expect(pool.usedBytes).toBe(textureBytes)
  })

  it('frees older pictures to make room for a new render', () => {
    const textureBytes = SIZE.width * SIZE.height * 4
    const { renderer, pool, cache } = setUp(textureBytes * 2)
    executeRender({ nodes: NODES, target: 'copy' }, { renderer, pool, cache })
    const other: RenderNode = {
      kind: RenderNodeKind.Pass,
      key: 'other',
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [0, 0, 0, 1],
      ...SIZE,
    }
    executeRender(
      { nodes: [other], target: 'other' },
      { renderer, pool, cache },
    )
    expect(cache.has('image')).toBe(false)
    expect(cache.has('copy')).toBe(true)
    expect(cache.has('other')).toBe(true)
    expect(renderer.textures.size).toBe(2)
  })

  it('refuses an image whose pixels do not match its size', () => {
    const { renderer, pool, cache } = setUp()
    const broken: RenderNode = {
      kind: RenderNodeKind.Image,
      key: 'image',
      source: {
        kind: PixelSourceKind.Pixels,
        pixels: { width: 2, height: 2, data: new Uint8Array(4) },
      },
    }
    expect(() =>
      executeRender(
        { nodes: [broken], target: 'image' },
        { renderer, pool, cache },
      ),
    ).toThrow(/2 × 2 picture needs 16 bytes, not 4/)
    expect(renderer.textures.size).toBe(0)
  })

  it('refuses a picture bigger than the GPU can hold', () => {
    const renderer = new FakeRenderer(undefined, 4)
    const pool = new TexturePool(renderer, 1024 * 1024)
    const cache = new RenderCache(pool)
    const big: RenderNode = {
      kind: RenderNodeKind.Pass,
      key: 'big',
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [0, 0, 0, 1],
      width: 5,
      height: 1,
    }
    expect(() =>
      executeRender({ nodes: [big], target: 'big' }, { renderer, pool, cache }),
    ).toThrow(TextureSizeError)
  })

  it('hands a texture back when its pass fails, and keeps nothing for that key', () => {
    const { renderer, pool, cache } = setUp()
    renderer.runPass = () => {
      throw new Error('driver error')
    }
    expect(() =>
      executeRender(
        { nodes: NODES, target: 'copy' },
        { renderer, pool, cache },
      ),
    ).toThrow('driver error')
    expect(cache.has('copy')).toBe(false)
    expect(cache.has('image')).toBe(true)
    expect(pool.acquire(SIZE)).toBeDefined()
    expect(renderer.created).toBe(2)
  })
})
