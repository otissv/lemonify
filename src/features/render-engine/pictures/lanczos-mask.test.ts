import { describe, expect, it } from 'vitest'

import {
  LANCZOS_MASK_ZERO,
  lanczosMask,
  lanczosWeights,
} from '@/features/render-engine/pictures/lanczos-mask'

/** The number a mask keeps in two bytes, a high byte then a low one, less the zero it is offset by. */
function twoBytes(data: Uint8Array, index: number): number {
  return (data[index] ?? 0) * 256 + (data[index + 1] ?? 0) - LANCZOS_MASK_ZERO
}

describe('the weights of a lanczos3 shrink, as libvips makes its mask for an 8-bit picture', () => {
  it('is the pixel itself at a factor of one, every other tap at a zero of lanczos3', () => {
    const { first, weights } = lanczosWeights(1, 0, 10)
    expect(first).toBe(7)
    expect(weights).toEqual([0, 0, 0, 4096, 0, 0, 0])
  })

  it('reaches three times the factor each side of where it samples', () => {
    const { first, weights } = lanczosWeights(2, 0, 5)
    expect(first).toBe(5)
    expect(weights).toHaveLength(12)
  })

  it('cuts each weight down to a whole number out of 4096, so they add up to no more than 4096', () => {
    for (const factor of [1.25, 2, 320 / 144, 3.9]) {
      for (const place of [0, 1, 7, 50]) {
        const { weights } = lanczosWeights(factor, 0, place)
        const total = weights.reduce((sum, weight) => sum + weight, 0)
        for (const weight of weights)
          expect(Number.isInteger(weight)).toBe(true)
        expect(total).toBeLessThanOrEqual(4096)
        expect(total).toBeGreaterThan(4096 - weights.length)
      }
    }
  })

  it('samples at the place to the 1/64 of a pixel libvips takes it to, moved by the centring offset', () => {
    const moved = lanczosWeights(2, 0.25, 5)
    const quantised = lanczosWeights(2, 0.25 + 1 / 1000, 5)
    expect(quantised).toEqual(moved)
    expect(moved).not.toEqual(lanczosWeights(2, 0, 5))
  })
})

describe('a lanczos3 mask as a picture the shader reads', () => {
  it('has a column per output pixel: where its taps start from the first pixel read, then its weights two to a pixel', () => {
    const mask = lanczosMask(2, 0, { start: 4, end: 7 }, 2)
    const width = 3
    expect(mask.width).toBe(width)
    expect(mask.height).toBe(1 + 6)
    for (const [column, place] of [4, 5, 6].entries()) {
      const expected = lanczosWeights(2, 0, place)
      const texel = (row: number) => (row * width + column) * 4
      expect(twoBytes(mask.data, texel(0))).toBe(expected.first - 2)
      expect(twoBytes(mask.data, texel(0) + 2)).toBe(expected.weights.length)
      for (const [tap, weight] of expected.weights.entries()) {
        const at = texel(1 + Math.floor(tap / 2)) + (tap % 2) * 2
        expect(twoBytes(mask.data, at)).toBe(weight)
      }
    }
  })

  it('keeps negative weights and a first tap before the first pixel read', () => {
    const mask = lanczosMask(2, 0, { start: 0, end: 1 }, 0)
    const weights = lanczosWeights(2, 0, 0)
    expect(weights.weights.some((weight) => weight < 0)).toBe(true)
    expect(twoBytes(mask.data, 0)).toBe(weights.first)
    expect(weights.first).toBeLessThan(0)
  })
})
