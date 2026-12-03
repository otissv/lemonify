import { describe, expect, it } from 'vitest'

import {
  fixedKeepsOpaque,
  fixedPointMask,
  gaussianMask,
  kernelKeepsOpaque,
  kernelPixels,
  separableKeepsOpaque,
} from '@/features/render-engine/pictures/filter-kernels'

function kernel(weights: ReadonlyArray<number>, scale: number, offset = 0) {
  return { width: 3, height: 3, weights, scale, offset }
}

describe('a Gaussian mask as libvips makes one (gaussmat)', () => {
  it('reaches until a weight falls under the least amplitude, each weight rounded from twenty times its height', () => {
    expect(gaussianMask(1, 0.2, true)).toEqual({
      weights: [12, 20, 12],
      scale: 44,
    })
    expect(gaussianMask(2.5, 0.2, true)).toEqual({
      weights: [6, 10, 15, 18, 20, 18, 15, 10, 6],
      scale: 118,
    })
  })

  it('is a single weight for a sigma too small to reach a neighbour', () => {
    expect(gaussianMask(0.3, 0.2, true)).toEqual({ weights: [20], scale: 20 })
  })

  it('keeps the heights as they are at float precision', () => {
    const { weights, scale } = gaussianMask(1, 0.2, false)
    expect(weights).toEqual([Math.exp(-0.5), 1, Math.exp(-0.5)])
    expect(scale).toBeCloseTo(1 + 2 * Math.exp(-0.5), 12)
  })

  it('reaches further for a smaller least amplitude', () => {
    expect(gaussianMask(1, 0.05, true).weights).toHaveLength(5)
  })
})

describe('a mask in fixed point, as libvips’ vector path shrinks one for 8-bit pictures', () => {
  it('scales the weights over the scale to whole numbers out of a power of two that keeps the largest under 64', () => {
    expect(fixedPointMask({ weights: [12, 20, 12], scale: 44 })).toEqual({
      weights: [35, 58, 35],
      shift: 7,
    })
    expect(fixedPointMask({ weights: [9, 20, 9], scale: 38 })).toEqual({
      weights: [15, 34, 15],
      shift: 6,
    })
  })
})

describe('whether a kernel keeps an opaque picture opaque as libvips works it out', () => {
  it('does for a kernel whose weights add up to its scale', () => {
    expect(kernelKeepsOpaque(kernel([1, 1, 1, 1, 1, 1, 1, 1, 1], 9))).toBe(true)
    expect(
      kernelKeepsOpaque(kernel([-1, -1, -1, -1, 32, -1, -1, -1, -1], 24)),
    ).toBe(true)
  })

  it('does not for one that adds up to more or less than its scale, or adds an offset', () => {
    expect(
      kernelKeepsOpaque(kernel([-1, -1, -1, -1, 8, -1, -1, -1, -1], 1)),
    ).toBe(false)
    expect(kernelKeepsOpaque(kernel([0, 0, 0, 0, 1, 0, 0, 0, 0], 1, 4))).toBe(
      false,
    )
  })

  it('does not for a fixed-point mask whose weights fall short of the whole, as some small sigmas’ do', () => {
    expect(fixedKeepsOpaque(fixedPointMask(gaussianMask(1, 0.2, true)))).toBe(
      true,
    )
    expect(
      fixedKeepsOpaque(fixedPointMask(gaussianMask(0.45, 0.05, true))),
    ).toBe(false)
  })

  it('works out a float mask twice, across then down', () => {
    expect(separableKeepsOpaque({ weights: [1, 2, 1], scale: 4 })).toBe(true)
    expect(separableKeepsOpaque({ weights: [1, 2, 1], scale: 5 })).toBe(false)
  })
})

describe('a kernel as a picture the shader reads', () => {
  it('keeps each weight as the bytes of a 32-bit float, lowest first, one weight a pixel', () => {
    const pixels = kernelPixels([0.3, -2], 2, 1)
    expect(pixels).toMatchObject({ width: 2, height: 1 })
    const bytes = new DataView(pixels.data.buffer)
    expect(bytes.getFloat32(0, true)).toBe(Math.fround(0.3))
    expect(bytes.getFloat32(4, true)).toBe(-2)
  })
})
