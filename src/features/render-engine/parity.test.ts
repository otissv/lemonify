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

/** A picture of one grey, every pixel opaque. */
function opaque(width: number, height: number, value: number): Pixels {
  const made = picture(width, height, value)
  for (let at = 3; at < made.data.length; at += 4) made.data[at] = 255
  return made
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

  it('judges the worst pixel by colour multiplied by alpha, as the screen shows it, and alpha as it is (decision 35)', () => {
    const expected = picture(1000, 1, 255)
    const actual = picture(1000, 1, 255)
    expected.data.set([255, 0, 0, 3], 0)
    actual.data.set([170, 0, 0, 3], 0)
    const seeThrough = compareWithSharp(actual, expected)
    expect(seeThrough.worstDifference).toBeCloseTo((85 * 3) / 255, 10)
    expect(seeThrough.passes).toBe(true)
    expected.data.set([200, 0, 0, 128], 4)
    actual.data.set([130, 0, 0, 128], 4)
    const halfSeen = compareWithSharp(actual, expected)
    expect(halfSeen.worstDifference).toBeCloseTo((70 * 128) / 255, 10)
    expect(halfSeen.passes).toBe(false)
  })

  it('still counts a see-through pixel off by more than 3 against the share', () => {
    const expected = picture(100, 1, 255)
    const actual = picture(100, 1, 255)
    expected.data.set([255, 0, 0, 3], 0)
    actual.data.set([170, 0, 0, 3], 0)
    expect(compareWithSharp(actual, expected).withinShare).toBe(99 / 100)
  })

  it('passes a pixel exactly 32 off when the share holds', () => {
    const expected = opaque(1000, 1, 50)
    const actual = opaque(1000, 1, 50)
    actual.data[0] = 50 + 32
    expect(compareWithSharp(actual, expected).passes).toBe(true)
    actual.data[0] = 50 + 33
    expect(compareWithSharp(actual, expected).passes).toBe(false)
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

function pixel(...rgba: ReadonlyArray<number>): Pixels {
  return { width: 1, height: 1, data: new Uint8Array(rgba) }
}

describe('compareZoomedOut (decisions 26 and 32, a smaller view against the full-size picture shrunk to it)', () => {
  it('states the rule: an average difference of at most 3/255', () => {
    expect(ZOOMED_OUT_AVERAGE_DIFFERENCE).toBe(3)
  })

  it('averages the difference of every channel of every pixel', () => {
    const actual = opaque(2, 1, 10)
    actual.data[0] = 30
    const result = compareZoomedOut(actual, opaque(2, 1, 10))
    expect(result).toEqual({
      sameSize: true,
      averageDifference: 20 / 8,
      passes: true,
    })
  })

  it('counts colour multiplied by alpha, as the screen shows it, so the colour of a pixel no one can see does not count', () => {
    expect(
      compareZoomedOut(pixel(255, 255, 255, 0), pixel(0, 0, 0, 0))
        .averageDifference,
    ).toBe(0)
    const half = compareZoomedOut(pixel(200, 0, 0, 102), pixel(100, 0, 0, 102))
    expect(half.averageDifference).toBeCloseTo((100 * 102) / 255 / 4, 10)
  })

  it('counts a difference in alpha as it is', () => {
    const result = compareZoomedOut(pixel(0, 0, 0, 40), pixel(0, 0, 0, 0))
    expect(result.averageDifference).toBe(10)
  })

  it('passes a picture off by 3 everywhere and fails one off by more on average, however few pixels', () => {
    expect(compareZoomedOut(opaque(4, 4, 13), opaque(4, 4, 10)).passes).toBe(
      true,
    )
    const spiky = opaque(2, 1, 10)
    spiky.data.fill(255, 0, 4)
    expect(compareZoomedOut(spiky, opaque(2, 1, 10)).passes).toBe(false)
  })

  it('never passes pictures of different sizes', () => {
    expect(compareZoomedOut(picture(4, 4, 10), picture(4, 3, 10))).toEqual({
      sameSize: false,
      averageDifference: 255,
      passes: false,
    })
  })
})
