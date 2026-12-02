import { describe, expect, it } from 'vitest'

import {
  PARITY_CHANNEL_TOLERANCE,
  PARITY_WITHIN_SHARE,
  PARITY_WORST_DIFFERENCE,
  ZOOMED_OUT_AVERAGE_DIFFERENCE,
  compareWithSharp,
  compareZoomedOut,
} from '@/features/render-engine/parity'
import type { Pixels } from '@/features/render-engine/renderer'

function picture(width: number, height: number, value: number): Pixels {
  return { width, height, data: new Uint8Array(width * height * 4).fill(value) }
}

describe('compareWithSharp (decision 16, parity tolerance)', () => {
  it('states the one rule for every step', () => {
    expect(PARITY_CHANNEL_TOLERANCE).toBe(3)
    expect(PARITY_WITHIN_SHARE).toBe(0.995)
    expect(PARITY_WORST_DIFFERENCE).toBe(32)
  })

  it('passes identical pictures', () => {
    const result = compareWithSharp(picture(4, 4, 10), picture(4, 4, 10))
    expect(result).toEqual({
      sameSize: true,
      withinShare: 1,
      worstDifference: 0,
      passes: true,
    })
  })

  it('passes a picture that is off by the tolerance on every channel', () => {
    const result = compareWithSharp(picture(4, 4, 13), picture(4, 4, 10))
    expect(result.passes).toBe(true)
    expect(result.withinShare).toBe(1)
    expect(result.worstDifference).toBe(3)
  })

  it('fails a picture shifted past the tolerance everywhere', () => {
    const result = compareWithSharp(picture(4, 4, 14), picture(4, 4, 10))
    expect(result.passes).toBe(false)
    expect(result.withinShare).toBe(0)
  })

  it('allows up to half a percent of pixels past the tolerance', () => {
    const expected = picture(100, 10, 50)
    const actual = picture(100, 10, 50)
    for (let pixel = 0; pixel < 5; pixel += 1) actual.data[pixel * 4] = 60
    expect(compareWithSharp(actual, expected).passes).toBe(true)
    actual.data[5 * 4] = 60
    expect(compareWithSharp(actual, expected).passes).toBe(false)
  })

  it('counts a pixel once however many of its channels are off', () => {
    const expected = picture(200, 1, 50)
    const actual = picture(200, 1, 50)
    actual.data.fill(60, 0, 4)
    const result = compareWithSharp(actual, expected)
    expect(result.withinShare).toBe(199 / 200)
    expect(result.passes).toBe(true)
  })

  it('fails when any pixel is more than 32 off, even alone', () => {
    const expected = picture(1000, 1, 50)
    const actual = picture(1000, 1, 50)
    actual.data[3] = 50 + 33
    const result = compareWithSharp(actual, expected)
    expect(result.worstDifference).toBe(33)
    expect(result.withinShare).toBeGreaterThan(PARITY_WITHIN_SHARE)
    expect(result.passes).toBe(false)
  })

  it('passes a pixel exactly 32 off when the share holds', () => {
    const expected = picture(1000, 1, 50)
    const actual = picture(1000, 1, 50)
    actual.data[0] = 50 + 32
    expect(compareWithSharp(actual, expected).passes).toBe(true)
  })

  it('fails pictures of different sizes', () => {
    const result = compareWithSharp(picture(4, 3, 0), picture(3, 4, 0))
    expect(result).toEqual({
      sameSize: false,
      withinShare: 0,
      worstDifference: 255,
      passes: false,
    })
  })

  it('refuses pixel data that does not match its size', () => {
    const broken: Pixels = { width: 2, height: 2, data: new Uint8Array(3) }
    expect(() => compareWithSharp(broken, picture(2, 2, 0))).toThrow(
      /2 × 2 picture needs 16 bytes, not 3/,
    )
  })
})
describe('compareZoomedOut (decision 26, a smaller view against the full-size picture shrunk to it)', () => {
  it('states the rule: an average difference of at most 3/255', () => {
    expect(ZOOMED_OUT_AVERAGE_DIFFERENCE).toBe(3)
  })

  it('averages the difference of every channel of every pixel', () => {
    const actual = picture(2, 1, 10)
    actual.data[0] = 30
    const result = compareZoomedOut(actual, picture(2, 1, 10))
    expect(result).toEqual({
      sameSize: true,
      averageDifference: 20 / 8,
      passes: true,
    })
  })

  it('passes a picture off by 3 everywhere and fails one off by more on average, however few pixels', () => {
    expect(compareZoomedOut(picture(4, 4, 13), picture(4, 4, 10)).passes).toBe(
      true,
    )
    const spiky = picture(2, 1, 10)
    spiky.data.fill(255, 0, 4)
    expect(compareZoomedOut(spiky, picture(2, 1, 10)).passes).toBe(false)
  })

  it('never passes pictures of different sizes', () => {
    expect(compareZoomedOut(picture(4, 4, 10), picture(4, 3, 10))).toEqual({
      sameSize: false,
      averageDifference: 255,
      passes: false,
    })
  })
})
