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

function draw(
  dabs: ReadonlyArray<number>,
  rest: ReadonlyArray<number> = [],
  hardness = 1,
): LayDraw {
  return {
    kind: StrokeDrawKind.Lay,
    erase: false,
    colour: [1, 0, 0],
    hardness,
    flow: 1,
    opacity: 1,
    clip: [0, 0, 2, 0, 2, 2, 0, 2],
    dabs: new Float32Array(dabs),
    ...(rest.length === 0 ? {} : { rest: new Float32Array(rest) }),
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

  it('takes the dabs a change carries apart from the rest after them as settled', () => {
    const { cache, kept } = setUp()
    kept.keep('stroke', draw(A, B), SIZE, cache)
    expect(kept.take('stroke', draw([...A, ...B], C), SIZE, cache)).toEqual({
      settled: 2,
    })
  })

  it('gives back the settled dabs it kept and how many they are, while the change settles at least as many', () => {
    const { pool, cache, kept } = setUp()
    const texture = pool.acquire(SIZE)
    kept.keep('stroke', draw(A, B), SIZE, cache, {
      key: 'dabs-1',
      texture,
      count: 1,
    })
    expect(kept.take('stroke', draw([...A, ...B], C), SIZE, cache)).toEqual({
      texture,
      drawn: 1,
      settled: 2,
    })
    expect(cache.has('dabs-1')).toBe(false)
  })

  it('frees the settled dabs it kept once a change settles fewer of them', () => {
    const { pool, cache, kept } = setUp()
    const texture = pool.acquire(SIZE)
    kept.keep('stroke', draw([...A, ...B]), SIZE, cache, {
      key: 'dabs-1',
      texture,
      count: 2,
    })
    expect(kept.take('stroke', draw(A, B), SIZE, cache)).toEqual({
      settled: 1,
    })
    expect(cache.has('dabs-1')).toBe(false)
    expect(pool.acquire(SIZE)).toBe(texture)
  })

  it('knows nothing of a stroke drawn another way or at another size', () => {
    const { cache, kept } = setUp()
    kept.keep('stroke', draw(A), SIZE, cache)
    expect(kept.take('stroke', draw(A, [], 0.5), SIZE, cache)).toBeUndefined()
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

describe('the settled dabs a change came without (decision 43)', () => {
  it('puts back the settled dabs a change was sent without, from those it keeps of the series, before the ones it came with', () => {
    const { cache, kept } = setUp()
    kept.keep('stroke', draw([...A, ...B], C), SIZE, cache)
    const whole = kept.filled('stroke', draw(C, A), 2)
    expect([...(whole?.dabs ?? [])]).toEqual([...A, ...B, ...C])
    expect([...(whole?.rest ?? [])]).toEqual(A)
  })

  it('puts back only as many as the change was sent without', () => {
    const { cache, kept } = setUp()
    kept.keep('stroke', draw([...A, ...B]), SIZE, cache)
    expect([...(kept.filled('stroke', draw(C), 1)?.dabs ?? [])]).toEqual([
      ...A,
      ...C,
    ])
  })

  it('has nothing to put back for a series it does not know, or one it keeps fewer dabs of', () => {
    const { cache, kept } = setUp()
    expect(kept.filled('stroke', draw(C), 1)).toBeUndefined()
    kept.keep('stroke', draw(A), SIZE, cache)
    expect(kept.filled('stroke', draw(C), 2)).toBeUndefined()
  })

  it('keeps the dabs it put back, so the next change can come without them too', () => {
    const { cache, kept } = setUp()
    kept.keep('stroke', draw(A), SIZE, cache)
    const second = kept.filled('stroke', draw(B), 1)
    if (second === undefined) throw new Error('Nothing put back.')
    expect(kept.take('stroke', second, SIZE, cache)).toEqual({ settled: 2 })
    kept.keep('stroke', second, SIZE, cache)
    expect([...(kept.filled('stroke', draw(C), 2)?.dabs ?? [])]).toEqual([
      ...A,
      ...B,
      ...C,
    ])
  })

  it('keeps a change sent whole for the next change to come without its dabs', () => {
    const { cache, kept } = setUp()
    kept.keep('stroke', draw([...A, ...B]), SIZE, cache)
    kept.keep('stroke', draw([...B, ...A]), SIZE, cache)
    expect([...(kept.filled('stroke', draw(C), 2)?.dabs ?? [])]).toEqual([
      ...B,
      ...A,
      ...C,
    ])
  })
})
