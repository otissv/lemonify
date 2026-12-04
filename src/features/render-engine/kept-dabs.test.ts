import { describe, expect, it } from 'vitest'

import { KEPT_SERIES, KeptDabs } from '@/features/render-engine/kept-dabs'
import { RenderCache } from '@/features/render-engine/render-cache'
import { StrokeDrawKind } from '@/features/render-engine/stroke-draws'
import type { LayDraw } from '@/features/render-engine/stroke-draws'
import { FakeRenderer } from '@/features/render-engine/testing/fake-renderer'
import { TexturePool } from '@/features/render-engine/texture-pool'

const SIZE = { width: 2, height: 2 }
const A = [1, 1, 1, 1]
const B = [2, 2, 1, 1]
const C = [3, 3, 1, 1]

function draw(dabs: ReadonlyArray<number>, hardness = 1): LayDraw {
  return {
    kind: StrokeDrawKind.Lay,
    erase: false,
    colour: [1, 0, 0],
    hardness,
    flow: 1,
    opacity: 1,
    clip: [0, 0, 2, 0, 2, 2, 0, 2],
    dabs: new Float32Array(dabs),
  }
}

function setUp(): { pool: TexturePool; cache: RenderCache; kept: KeptDabs } {
  const pool = new TexturePool(new FakeRenderer(), 1024 * 1024)
  const cache = new RenderCache(pool)
  return { pool, cache, kept: new KeptDabs() }
}

describe('the dabs kept of the stroke being drawn (decision 40)', () => {
  it('knows nothing of a series it has not seen', () => {
    const { cache, kept } = setUp()
    expect(kept.take('stroke', draw(A), SIZE, cache)).toBeUndefined()
  })

  it('says how many dabs a change shares with the last, which have settled', () => {
    const { cache, kept } = setUp()
    kept.keep('stroke', draw([...A, ...B]), SIZE, cache)
    expect(kept.take('stroke', draw([...A, ...C]), SIZE, cache)).toEqual({
      settled: 1,
    })
  })

  it('gives back the settled dabs it kept and how many they are, while the change starts with them', () => {
    const { pool, cache, kept } = setUp()
    const texture = pool.acquire(SIZE)
    kept.keep('stroke', draw([...A, ...B]), SIZE, cache, {
      key: 'dabs-1',
      texture,
      count: 1,
    })
    expect(kept.take('stroke', draw([...A, ...B, ...C]), SIZE, cache)).toEqual({
      texture,
      drawn: 1,
      settled: 2,
    })
    expect(cache.has('dabs-1')).toBe(false)
  })

  it('frees the settled dabs it kept once a change no longer starts with them', () => {
    const { pool, cache, kept } = setUp()
    const texture = pool.acquire(SIZE)
    kept.keep('stroke', draw([...A, ...B]), SIZE, cache, {
      key: 'dabs-1',
      texture,
      count: 1,
    })
    expect(kept.take('stroke', draw([...B, ...A]), SIZE, cache)).toEqual({
      settled: 0,
    })
    expect(cache.has('dabs-1')).toBe(false)
    expect(pool.acquire(SIZE)).toBe(texture)
  })

  it('knows nothing of a stroke drawn another way or at another size', () => {
    const { cache, kept } = setUp()
    kept.keep('stroke', draw(A), SIZE, cache)
    expect(kept.take('stroke', draw(A, 0.5), SIZE, cache)).toBeUndefined()
    kept.keep('stroke', draw(A), SIZE, cache)
    expect(
      kept.take('stroke', draw(A), { width: 3, height: 2 }, cache),
    ).toBeUndefined()
  })

  it('gives only how many dabs settled once the cache has freed the dabs it kept', () => {
    const { pool, cache, kept } = setUp()
    kept.keep('stroke', draw(A), SIZE, cache, {
      key: 'dabs-1',
      texture: pool.acquire(SIZE),
      count: 1,
    })
    cache.clear()
    expect(kept.take('stroke', draw(A), SIZE, cache)).toEqual({ settled: 1 })
  })

  it('remembers only the latest series, so a long session does not grow it', () => {
    const { cache, kept } = setUp()
    for (let index = 0; index <= KEPT_SERIES; index += 1) {
      kept.keep(`stroke-${index}`, draw(A), SIZE, cache)
    }
    expect(kept.take('stroke-0', draw(A), SIZE, cache)).toBeUndefined()
    expect(
      kept.take(`stroke-${KEPT_SERIES}`, draw(A), SIZE, cache),
    ).toBeDefined()
  })
})
