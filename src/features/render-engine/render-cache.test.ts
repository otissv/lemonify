import { describe, expect, it } from 'vitest'

import { RenderCache } from '@/features/render-engine/render-cache'
import { TexturePool } from '@/features/render-engine/texture-pool'
import { FakeRenderer } from '@/features/render-engine/testing/fake-renderer'

const SIZE = { width: 10, height: 10 }
const BYTES = 400

function setUp(limitTextures = 8): {
  renderer: FakeRenderer
  pool: TexturePool
  cache: RenderCache
} {
  const renderer = new FakeRenderer()
  const pool = new TexturePool(renderer, BYTES * limitTextures)
  const cache = new RenderCache(pool)
  return { renderer, pool, cache }
}

describe('the render cache by plan key', () => {
  it('finds a picture by its key', () => {
    const { pool, cache } = setUp()
    const texture = pool.acquire(SIZE)
    cache.put('a', texture)
    expect(cache.get('a')).toBe(texture)
    expect(cache.has('a')).toBe(true)
    expect(cache.get('b')).toBeUndefined()
  })

  it('hands the old picture back to the pool when a key is put again', () => {
    const { renderer, pool, cache } = setUp()
    const first = pool.acquire(SIZE)
    cache.put('a', first)
    cache.put('a', pool.acquire(SIZE))
    expect(pool.acquire(SIZE)).toBe(first)
    expect(renderer.created).toBe(2)
  })

  it('frees the least recently used picture first (decision 17)', () => {
    const { pool, cache } = setUp()
    cache.put('a', pool.acquire(SIZE))
    cache.put('b', pool.acquire(SIZE))
    cache.get('a')
    expect(cache.evictLeastRecent()).toBe(true)
    expect(cache.has('b')).toBe(false)
    expect(cache.has('a')).toBe(true)
  })

  it('never frees a pinned picture', () => {
    const { pool, cache } = setUp()
    cache.put('a', pool.acquire(SIZE))
    const unpin = cache.pin(['a'])
    expect(cache.evictLeastRecent()).toBe(false)
    unpin()
    expect(cache.evictLeastRecent()).toBe(true)
  })

  it('keeps a key pinned until every pin on it is taken off', () => {
    const { pool, cache } = setUp()
    cache.put('a', pool.acquire(SIZE))
    const first = cache.pin(['a'])
    const second = cache.pin(['a'])
    first()
    expect(cache.evictLeastRecent()).toBe(false)
    second()
    second()
    expect(cache.evictLeastRecent()).toBe(true)
  })

  it('frees cached pictures when the pool runs out of room', () => {
    const { renderer, pool, cache } = setUp(2)
    pool.setEvictor(cache)
    cache.put('a', pool.acquire(SIZE))
    cache.put('b', pool.acquire(SIZE))
    cache.put('c', pool.acquire(SIZE))
    expect(cache.has('a')).toBe(false)
    expect(cache.has('b')).toBe(true)
    expect(cache.has('c')).toBe(true)
    expect(renderer.textures.size).toBe(2)
  })

  it('takes a picture out to be drawn on again, without handing it to the pool', () => {
    const { renderer, pool, cache } = setUp()
    const texture = pool.acquire(SIZE)
    cache.put('a', texture)
    expect(cache.take('a')).toBe(texture)
    expect(cache.has('a')).toBe(false)
    expect(pool.acquire(SIZE)).not.toBe(texture)
    expect(renderer.created).toBe(2)
  })

  it('takes out nothing it does not have, or that a render still reads', () => {
    const { pool, cache } = setUp()
    expect(cache.take('a')).toBeUndefined()
    cache.put('a', pool.acquire(SIZE))
    const unpin = cache.pin(['a'])
    expect(cache.take('a')).toBeUndefined()
    unpin()
    expect(cache.take('a')).toBeDefined()
  })

  it('frees a picture it is told to, handing it to the pool, unless a render still reads it', () => {
    const { pool, cache } = setUp()
    const texture = pool.acquire(SIZE)
    cache.put('a', texture)
    const unpin = cache.pin(['a'])
    cache.free('a')
    expect(cache.has('a')).toBe(true)
    unpin()
    cache.free('a')
    expect(cache.has('a')).toBe(false)
    expect(pool.acquire(SIZE)).toBe(texture)
  })

  it('empties into the pool when cleared', () => {
    const { pool, cache } = setUp()
    const texture = pool.acquire(SIZE)
    cache.put('a', texture)
    cache.clear()
    expect(cache.has('a')).toBe(false)
    expect(pool.acquire(SIZE)).toBe(texture)
  })
})
