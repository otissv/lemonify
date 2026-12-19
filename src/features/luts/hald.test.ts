import { describe, expect, it } from 'vitest'

import { haldLevelFor, lutFromHald, lutToHald } from '@/features/luts/hald'
import { LutFileError, identityLut } from '@/features/luts/lut'

describe('lutFromHald', () => {
  it('reads an 8-bit Hald image, red fastest, ignoring alpha', () => {
    const image = lutToHald(identityLut(4))
    const data = new Uint8Array(image.width * image.height * 4)
    for (let pixel = 0; pixel < image.width * image.height; pixel += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        data[pixel * 4 + channel] = Math.round(
          (image.data[pixel * 3 + channel] ?? 0) / 257,
        )
      }
      data[pixel * 4 + 3] = 7
    }
    const lut = lutFromHald({ ...image, data, channels: 4 })
    expect(lut).toEqual(identityLut(4))
  })

  it.each([
    ['not square', 8, 4],
    ['not a cube of a level', 10, 10],
    ['larger than the largest LUT', 1728, 1728],
  ])('refuses an image that is %s', (_name, width, height) => {
    const data = new Uint8Array(width * height * 3)
    expect(() => lutFromHald({ data, width, height, channels: 3 })).toThrow(
      LutFileError,
    )
  })

  it('refuses pixel data of the wrong length, or without colour', () => {
    const data = new Uint8Array(8 * 8 * 3 - 1)
    expect(() =>
      lutFromHald({ data, width: 8, height: 8, channels: 3 }),
    ).toThrow(LutFileError)
    expect(() =>
      lutFromHald({
        data: new Uint8Array(64),
        width: 8,
        height: 8,
        channels: 1,
      }),
    ).toThrow(LutFileError)
  })
})

describe('lutToHald', () => {
  it('writes a level cubed square of 16-bit pixels that reads back', () => {
    const image = lutToHald(identityLut(16))
    expect([image.width, image.height]).toEqual([64, 64])
    const lut = lutFromHald(image)
    for (const [index, value] of lut.values.entries()) {
      expect(value).toBeCloseTo(identityLut(16).values[index] ?? -1, 4)
    }
  })

  it('refuses a LUT whose size is not a square, or a 1D LUT', () => {
    expect(() => lutToHald(identityLut(17))).toThrow(LutFileError)
    expect(() => lutToHald({ ...identityLut(4), dimension: 1 })).toThrow(
      LutFileError,
    )
  })
})

describe('haldLevelFor', () => {
  it('gives the level whose grid is nearest the size asked', () => {
    expect([17, 33, 65].map(haldLevelFor)).toEqual([4, 6, 8])
  })
})
