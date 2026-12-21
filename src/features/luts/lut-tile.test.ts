import { describe, expect, it } from 'vitest'

import { identityLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'
import {
  LUT_TILE_SIZE,
  lutTilePixels,
  squareCrop,
} from '@/features/luts/lut-tile'

function inverting(): Lut {
  const values: number[] = []
  for (const b of [0, 1])
    for (const g of [0, 1])
      for (const r of [0, 1]) values.push(1 - r, 1 - g, 1 - b)
  return { ...identityLut(2), values: Float32Array.from(values) }
}

describe('squareCrop', () => {
  it('takes the middle of a wide picture', () => {
    expect(squareCrop(400, 200)).toEqual({ x: 100, y: 0, side: 200 })
  })

  it('takes the middle of a tall picture', () => {
    expect(squareCrop(200, 500)).toEqual({ x: 0, y: 150, side: 200 })
  })

  it('takes all of a square picture', () => {
    expect(squareCrop(64, 64)).toEqual({ x: 0, y: 0, side: 64 })
  })

  it('rounds an odd leftover down, so the crop stays inside the picture', () => {
    const { x, y, side } = squareCrop(201, 100)
    expect([x, y, side]).toEqual([50, 0, 100])
  })
})

describe('lutTilePixels', () => {
  const sample = Uint8ClampedArray.from([10, 120, 250, 255, 0, 0, 0, 128])

  it('shows a picture through the LUT, as the server showed it', () => {
    expect([...lutTilePixels(sample, inverting())]).toEqual([
      245, 135, 5, 255, 255, 255, 255, 128,
    ])
  })

  it('changes nothing through the identity LUT', () => {
    expect([...lutTilePixels(sample, identityLut(9))]).toEqual([...sample])
  })

  it('leaves the sample as it was, so the next LUT starts from it', () => {
    const before = [...sample]
    lutTilePixels(sample, inverting())
    expect([...sample]).toEqual(before)
  })

  it('gives pixels a canvas takes as they are', () => {
    expect(lutTilePixels(sample, inverting())).toBeInstanceOf(Uint8ClampedArray)
  })
})

describe('LUT_TILE_SIZE', () => {
  it('is twice the width of a library tile', () => {
    expect(LUT_TILE_SIZE).toBe(256)
  })
})
