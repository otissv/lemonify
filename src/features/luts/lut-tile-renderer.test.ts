import { describe, expect, it, vi } from 'vitest'

import { identityLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'
import { LutTileRenderer } from '@/features/luts/lut-tile-renderer'
import type { LutTileSources } from '@/features/luts/lut-tile-renderer'
import {
  LutTileReplyType,
  LutTileRequestType,
} from '@/features/luts/lut-tile-protocol'

function inverting(): Lut {
  const values: number[] = []
  for (const b of [0, 1])
    for (const g of [0, 1])
      for (const r of [0, 1]) values.push(1 - r, 1 - g, 1 - b)
  return { ...identityLut(2), values: Float32Array.from(values) }
}

const PIXELS = Uint8ClampedArray.from([10, 120, 250, 255])

function sources(over: Partial<LutTileSources> = {}): LutTileSources {
  return {
    readSample: vi.fn(async () => PIXELS),
    readLut: vi.fn(async () => inverting()),
    ...over,
  }
}

const SAMPLE = { type: LutTileRequestType.Sample, id: 1, url: '/sample' }
const RENDER = {
  type: LutTileRequestType.Render,
  id: 2,
  path: '/api/v1/luts/a/file',
}

describe('LutTileRenderer', () => {
  it('says when a sample is read', async () => {
    const renderer = new LutTileRenderer(sources())
    expect(await renderer.handle(SAMPLE)).toEqual({
      type: LutTileReplyType.Sampled,
      id: 1,
    })
  })

  it('shows the sample through a LUT', async () => {
    const renderer = new LutTileRenderer(sources())
    await renderer.handle(SAMPLE)
    const reply = await renderer.handle(RENDER)
    if (reply?.type !== LutTileReplyType.Rendered) throw new Error('no picture')
    expect(reply.id).toBe(2)
    expect([...new Uint8ClampedArray(reply.pixels)]).toEqual([245, 135, 5, 255])
  })

  it('waits for a sample asked for before the render', async () => {
    const renderer = new LutTileRenderer(sources())
    const [, reply] = await Promise.all([
      renderer.handle(SAMPLE),
      renderer.handle(RENDER),
    ])
    expect(reply?.type).toBe(LutTileReplyType.Rendered)
  })

  it('fails a render when no sample was asked for', async () => {
    const renderer = new LutTileRenderer(sources())
    expect(await renderer.handle(RENDER)).toEqual({
      type: LutTileReplyType.Failed,
      id: 2,
      message: 'No picture to preview the LUT on was asked for.',
    })
  })

  it('draws on the newest sample', async () => {
    const readSample = vi
      .fn<LutTileSources['readSample']>()
      .mockResolvedValueOnce(PIXELS)
      .mockResolvedValueOnce(Uint8ClampedArray.from([0, 0, 0, 255]))
    const renderer = new LutTileRenderer(sources({ readSample }))
    await renderer.handle(SAMPLE)
    await renderer.handle({ ...SAMPLE, id: 3, url: '/other' })
    const reply = await renderer.handle(RENDER)
    if (reply?.type !== LutTileReplyType.Rendered) throw new Error('no picture')
    expect([...new Uint8ClampedArray(reply.pixels)]).toEqual([
      255, 255, 255, 255,
    ])
  })

  it('fails the sample, and the renders on it, when it cannot be read', async () => {
    const renderer = new LutTileRenderer(
      sources({
        readSample: vi.fn(async () => {
          throw new Error('The picture could not be read.')
        }),
      }),
    )
    expect(await renderer.handle(SAMPLE)).toEqual({
      type: LutTileReplyType.Failed,
      id: 1,
      message: 'The picture could not be read.',
    })
    expect(await renderer.handle(RENDER)).toEqual({
      type: LutTileReplyType.Failed,
      id: 2,
      message: 'The picture could not be read.',
    })
  })

  it('fails a render when its LUT cannot be read', async () => {
    const renderer = new LutTileRenderer(
      sources({
        readLut: vi.fn(async () => {
          throw new Error('The LUT could not be read.')
        }),
      }),
    )
    await renderer.handle(SAMPLE)
    expect(await renderer.handle(RENDER)).toEqual({
      type: LutTileReplyType.Failed,
      id: 2,
      message: 'The LUT could not be read.',
    })
  })

  it('answers a render cancelled while it waited for its LUT with nothing', async () => {
    let release: (lut: Lut) => void = () => undefined
    const readLut = vi.fn(
      () =>
        new Promise<Lut>((resolve) => {
          release = resolve
        }),
    )
    const renderer = new LutTileRenderer(sources({ readLut }))
    await renderer.handle(SAMPLE)
    const reply = renderer.handle(RENDER)
    await renderer.handle({ type: LutTileRequestType.Cancel, id: 2 })
    release(inverting())
    expect(await reply).toBeUndefined()
  })

  it('does not hold on to a cancel of a render it has finished', async () => {
    const renderer = new LutTileRenderer(sources())
    await renderer.handle(SAMPLE)
    await renderer.handle(RENDER)
    await renderer.handle({ type: LutTileRequestType.Cancel, id: 2 })
    const again = await renderer.handle(RENDER)
    expect(again?.type).toBe(LutTileReplyType.Rendered)
  })

  it('never starts a render cancelled before its sample was read', async () => {
    let release: (pixels: Uint8ClampedArray) => void = () => undefined
    const readSample = vi.fn(
      () =>
        new Promise<Uint8ClampedArray>((resolve) => {
          release = resolve
        }),
    )
    const readLut = vi.fn(async () => inverting())
    const renderer = new LutTileRenderer(sources({ readSample, readLut }))
    const sampled = renderer.handle(SAMPLE)
    const reply = renderer.handle(RENDER)
    await renderer.handle({ type: LutTileRequestType.Cancel, id: 2 })
    release(PIXELS)
    await sampled
    expect(await reply).toBeUndefined()
    expect(readLut).not.toHaveBeenCalled()
  })
})
