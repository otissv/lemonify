import { describe, expect, it } from 'vitest'

import type { Mask } from './mask'
import { maskKey } from './mask-key'

const SOURCE_A = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10'
const SOURCE_B = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a12'
const HEAD = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a11'

function withImage(sourceId: string): Mask {
  return {
    density: 100,
    steps: [
      {
        op: 'image',
        mode: 'add',
        strength: 100,
        image: {
          sourceId,
          channel: 'alpha',
          fit: 'inside',
          anchor: 'centre',
          x: 0,
          y: 0,
          scale: 100,
          rotation: 0,
        },
      },
    ],
  }
}

describe('the render key of a mask (masks section 1)', () => {
  it('is the same for the same mask, and changes when any part of it does', async () => {
    const hashes = new Map([
      [SOURCE_A, 'a'.repeat(64)],
      [SOURCE_B, 'b'.repeat(64)],
    ])
    const mask = withImage(SOURCE_A)

    expect(await maskKey(mask, hashes)).toBe(
      await maskKey(structuredClone(mask), hashes),
    )
    expect(await maskKey({ ...mask, density: 50 }, hashes)).not.toBe(
      await maskKey(mask, hashes),
    )
    expect(
      await maskKey(
        { ...mask, steps: [...mask.steps, { op: 'invert' }] },
        hashes,
      ),
    ).not.toBe(await maskKey(mask, hashes))
    expect(
      await maskKey({ ...mask, painting: { head: HEAD, count: 1 } }, hashes),
    ).not.toBe(await maskKey(mask, hashes))
    expect(await maskKey(withImage(SOURCE_B), hashes)).not.toBe(
      await maskKey(mask, hashes),
    )
  })

  it('names an image by its content, so the same picture stored twice gives the same key', async () => {
    const same = new Map([
      [SOURCE_A, 'c'.repeat(64)],
      [SOURCE_B, 'c'.repeat(64)],
    ])

    expect(await maskKey(withImage(SOURCE_A), same)).toBe(
      await maskKey(withImage(SOURCE_B), same),
    )
  })

  it("refuses a mask whose image's content is not known", async () => {
    await expect(maskKey(withImage(SOURCE_A), new Map())).rejects.toThrow(
      SOURCE_A,
    )
  })
})
