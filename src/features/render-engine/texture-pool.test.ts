import { describe, expect, it } from 'vitest'

import { TEXTURE_MEMORY_LIMIT_BYTES } from '@/features/render-engine/render-engine-limits'
import { TextureMemoryError } from '@/features/render-engine/render-engine-errors'
import {
  TexturePool,
  textureBytes,
} from '@/features/render-engine/texture-pool'
import { TextureFormat } from '@/features/render-engine/renderer'
import { FakeRenderer } from '@/features/render-engine/testing/fake-renderer'

const SIZE = { width: 10, height: 10 }
const BYTES = 10 * 10 * 4

class CountingEvictor {
  calls = 0
  constructor(private readonly free: () => boolean) {}
  evictLeastRecent(): boolean {
    this.calls += 1
    return this.free()
  }
}

describe('the texture pool (decision 17, texture memory limit)', () => {
  it('limits texture memory to 512 MB by default', () => {
    expect(TEXTURE_MEMORY_LIMIT_BYTES).toBe(512 * 1024 * 1024)
    expect(new TexturePool(new FakeRenderer()).limitBytes).toBe(
      TEXTURE_MEMORY_LIMIT_BYTES,
    )
  })

  it('counts four bytes a pixel', () => {
    expect(textureBytes({ width: 2560, height: 2560 })).toBe(2560 * 2560 * 4)
  })

  it('counts sixteen bytes a pixel of a float texture', () => {
    expect(
      textureBytes({ width: 100, height: 10 }, TextureFormat.Rgba32Float),
    ).toBe(100 * 10 * 16)
  })

  it('makes a float texture when asked, and counts its memory', () => {
    const renderer = new FakeRenderer()
    const pool = new TexturePool(renderer, BYTES * 4)
    const texture = pool.acquire(SIZE, TextureFormat.Rgba32Float)
    expect(texture.format).toBe(TextureFormat.Rgba32Float)
    expect(pool.usedBytes).toBe(BYTES * 4)
  })

  it('reuses a released texture only for a picture of the same format', () => {
    const renderer = new FakeRenderer()
    const pool = new TexturePool(renderer, BYTES * 8)
    const eightBit = pool.acquire(SIZE)
    pool.release(eightBit)
    const float = pool.acquire(SIZE, TextureFormat.Rgba32Float)
    expect(float).not.toBe(eightBit)
    pool.release(float)
    expect(pool.acquire(SIZE, TextureFormat.Rgba32Float)).toBe(float)
    expect(pool.acquire(SIZE)).toBe(eightBit)
  })

  it('makes a texture and counts its memory', () => {
    const renderer = new FakeRenderer()
    const pool = new TexturePool(renderer, BYTES * 4)
    const texture = pool.acquire(SIZE)
    expect(texture).toMatchObject(SIZE)
    expect(pool.usedBytes).toBe(BYTES)
    expect(renderer.created).toBe(1)
  })

  it('at its limit, reuses a picture the cache frees that is the size asked for, rather than destroying it and making another', () => {
    const renderer = new FakeRenderer()
    const pool = new TexturePool(renderer, BYTES * 2)
    const cached = [pool.acquire(SIZE), pool.acquire(SIZE)]
    const evictor = new CountingEvictor(() => {
      const oldest = cached.shift()
      if (oldest === undefined) return false
      pool.release(oldest)
      return true
    })
    pool.setEvictor(evictor)
    const [first] = cached
    expect(pool.acquire(SIZE)).toBe(first)
    expect(evictor.calls).toBe(1)
    expect(renderer.created).toBe(2)
    expect(renderer.destroyed).toBe(0)
    expect(pool.usedBytes).toBe(BYTES * 2)
  })

  it('reuses a released texture of the same size instead of making one', () => {
    const renderer = new FakeRenderer()
    const pool = new TexturePool(renderer, BYTES * 4)
    const first = pool.acquire(SIZE)
    pool.release(first)
    expect(pool.acquire(SIZE)).toBe(first)
    expect(renderer.created).toBe(1)
    expect(pool.usedBytes).toBe(BYTES)
  })

  it('does not reuse a released texture of another size', () => {
    const renderer = new FakeRenderer()
    const pool = new TexturePool(renderer, BYTES * 4)
    pool.release(pool.acquire(SIZE))
    pool.acquire({ width: 5, height: 20 })
    expect(renderer.created).toBe(2)
  })

  it('frees idle textures, oldest first, before going over the limit', () => {
    const renderer = new FakeRenderer()
    const pool = new TexturePool(renderer, BYTES * 2)
    const older = pool.acquire(SIZE)
    const newer = pool.acquire(SIZE)
    pool.release(older)
    pool.release(newer)
    pool.acquire({ width: 20, height: 5 })
    expect(renderer.textures.has(older.id)).toBe(false)
    expect(renderer.textures.has(newer.id)).toBe(true)
    expect(pool.usedBytes).toBe(BYTES * 2)
  })

  it('asks the evictor to free cached pictures when nothing is idle', () => {
    const renderer = new FakeRenderer()
    const pool = new TexturePool(renderer, BYTES)
    const cached = pool.acquire(SIZE)
    const evictor = new CountingEvictor(() => {
      pool.release(cached)
      return true
    })
    pool.setEvictor(evictor)
    pool.acquire({ width: 20, height: 5 })
    expect(evictor.calls).toBe(1)
    expect(renderer.textures.has(cached.id)).toBe(false)
    expect(pool.usedBytes).toBe(BYTES)
  })

  it('refuses a texture when nothing more can be freed, and makes nothing', () => {
    const renderer = new FakeRenderer()
    const pool = new TexturePool(renderer, BYTES)
    pool.setEvictor(new CountingEvictor(() => false))
    pool.acquire(SIZE)
    expect(() => pool.acquire(SIZE)).toThrow(TextureMemoryError)
    expect(renderer.created).toBe(1)
    expect(pool.usedBytes).toBe(BYTES)
  })

  it('refuses a texture bigger than the whole limit', () => {
    const pool = new TexturePool(new FakeRenderer(), BYTES - 1)
    expect(() => pool.acquire(SIZE)).toThrow(
      /needs 400 bytes of texture memory, more than the limit of 399/,
    )
  })

  it('ignores a texture released twice or one it did not make', () => {
    const renderer = new FakeRenderer()
    const pool = new TexturePool(renderer, BYTES * 4)
    const texture = pool.acquire(SIZE)
    pool.release(texture)
    pool.release(texture)
    pool.release({ id: 999, ...SIZE, format: TextureFormat.Rgba8 })
    pool.acquire(SIZE)
    expect(pool.acquire(SIZE)).not.toBe(texture)
  })

  it('destroys every texture it made, in use or idle', () => {
    const renderer = new FakeRenderer()
    const pool = new TexturePool(renderer, BYTES * 4)
    pool.acquire(SIZE)
    pool.release(pool.acquire(SIZE))
    pool.destroyAll()
    expect(renderer.textures.size).toBe(0)
    expect(renderer.destroyed).toBe(2)
    expect(pool.usedBytes).toBe(0)
  })
})
