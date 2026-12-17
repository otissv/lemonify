import { describe, expect, it } from 'vitest'

import { keptDifference, tensorDifference } from './fill-measures.ts'

describe('how far one device’s tensor is from another’s', () => {
  it('is the difference’s size against the reference’s', () => {
    const reference = Float32Array.of(3, 4)
    expect(tensorDifference(reference, reference)).toEqual({
      relative: 0,
      nonFinite: 0,
    })
    expect(
      tensorDifference(reference, Float32Array.of(3, 4.5)).relative,
    ).toBeCloseTo(0.1)
  })

  it('counts the numbers that are not finite', () => {
    const found = tensorDifference(
      Float32Array.of(1, 1, 1),
      Float32Array.of(1, Number.NaN, Number.POSITIVE_INFINITY),
    )
    expect(found.nonFinite).toBe(2)
    expect(found.relative).toBe(Number.POSITIVE_INFINITY)
  })

  it('is refused for tensors of two sizes', () => {
    expect(() =>
      tensorDifference(new Float32Array(1), new Float32Array(2)),
    ).toThrow(RangeError)
  })
})

describe('how far a fill is from the picture where it keeps it', () => {
  const picture = Uint8Array.of(10, 20, 30, 255, 40, 50, 60, 255)

  it('reads only the pixels the model wrote and the fill leaves clear', () => {
    const fill = Uint8Array.of(13, 17, 30, 0, 200, 200, 200, 255)
    expect(keptDifference(picture, fill)).toBe(2)
  })

  it('leaves out the pixels outside the crop, which are all zero', () => {
    const fill = Uint8Array.of(0, 0, 0, 0, 43, 53, 63, 0)
    expect(keptDifference(picture, fill)).toBe(3)
  })

  it('is refused when the fill keeps nothing', () => {
    const fill = Uint8Array.of(1, 1, 1, 255, 1, 1, 1, 255)
    expect(() => keptDifference(picture, fill)).toThrow(RangeError)
  })
})
