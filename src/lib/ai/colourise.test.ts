import { describe, expect, it } from 'vitest'

import {
  colourisedPicture,
  colouriseInput,
  labToSrgb,
  resizePlanes,
  srgbToLab,
} from './colourise'

const RGBA = 4

function solid(
  width: number,
  height: number,
  [r, g, b, a]: [number, number, number, number],
): Uint8Array {
  const pixels = new Uint8Array(width * height * RGBA)
  for (let at = 0; at < width * height; at += 1)
    pixels.set([r, g, b, a], at * RGBA)
  return pixels
}

describe('srgbToLab', () => {
  it('matches OpenCV, whose gamma table is within a quarter of a unit of the exact curve, for the primaries, white, grey and a mixed colour', () => {
    const cases: Array<[[number, number, number], [number, number, number]]> = [
      [
        [1, 0, 0],
        [53.241, 80.094, 67.203],
      ],
      [
        [0, 1, 0],
        [87.738, -86.188, 83.172],
      ],
      [
        [0, 0, 1],
        [32.294, 79.188, -107.859],
      ],
      [
        [1, 1, 1],
        [100, 0, 0],
      ],
      [
        [0.5, 0.5, 0.5],
        [53.387, 0, 0],
      ],
      [
        [0.2, 0.4, 0.6],
        [41.888, 0.062, -32.984],
      ],
    ]
    for (const [rgb, lab] of cases) {
      const got = srgbToLab(...rgb)
      for (const [index, value] of lab.entries())
        expect(Math.abs((got[index] ?? 0) - value)).toBeLessThan(0.25)
    }
  })

  it('gives black as L 0', () => {
    expect(srgbToLab(0, 0, 0)).toEqual([0, 0, 0])
  })
})

describe('labToSrgb', () => {
  it('turns a colour back into itself', () => {
    const colours: Array<[number, number, number]> = [
      [1, 0, 0],
      [0.2, 0.4, 0.6],
      [0.9, 0.85, 0.1],
      [0.01, 0.02, 0.03],
    ]
    for (const rgb of colours) {
      const back = labToSrgb(...srgbToLab(...rgb))
      for (const [index, value] of rgb.entries())
        expect(back[index]).toBeCloseTo(value, 4)
    }
  })

  it('makes an equal grey from a lightness with no colour, as OpenCV does', () => {
    expect(labToSrgb(60, 0, 0)[0]).toBeCloseTo(0.56687, 4)
    expect(labToSrgb(20, 0, 0)[1]).toBeCloseTo(0.18938, 4)
  })
})

describe('resizePlanes', () => {
  it('keeps the planes as they are at the same size', () => {
    const planes = Float32Array.from([1, 2, 3, 4, 5, 6, 7, 8])
    expect(resizePlanes(planes, 2, 2, 2, 2, 2)).toEqual(planes)
  })

  it('scales each plane on its own, from pixel centres', () => {
    const planes = Float32Array.from([0, 10, 100, 110])
    const bigger = resizePlanes(planes, 2, 2, 1, 4, 1)
    expect(Array.from(bigger)).toEqual([
      0, 2.5, 7.5, 10, 100, 102.5, 107.5, 110,
    ])
  })

  it('refuses planes that are not the size it is told', () => {
    expect(() => resizePlanes(new Float32Array(3), 1, 2, 2, 4, 4)).toThrow(
      RangeError,
    )
  })
})

describe('colouriseInput', () => {
  it('gives the model three equal grey planes of its square, made from the lightness only', () => {
    const input = colouriseInput(solid(3, 2, [255, 0, 0, 255]), 3, 2, 4)
    expect(input).toHaveLength(3 * 16)
    const grey = labToSrgb(srgbToLab(1, 0, 0)[0], 0, 0)[0]
    for (let at = 0; at < 16; at += 1) {
      expect(input[at]).toBeCloseTo(grey, 5)
      expect(input[16 + at]).toBeCloseTo(grey, 5)
      expect(input[32 + at]).toBeCloseTo(grey, 5)
    }
  })

  it('refuses pixels that are not the picture it is told', () => {
    expect(() => colouriseInput(new Uint8Array(4), 2, 2, 4)).toThrow(RangeError)
  })
})

describe('colourisedPicture', () => {
  it('keeps the lightness and transparency of the picture and takes the colour from the model', () => {
    const pixels = solid(2, 2, [128, 128, 128, 90])
    const size = 4
    const ab = new Float32Array(2 * size * size)
    ab.fill(30, 0, size * size)
    ab.fill(-20, size * size)
    const result = colourisedPicture(pixels, 2, 2, ab, size)
    const [lightness] = srgbToLab(128 / 255, 128 / 255, 128 / 255)
    const expected = labToSrgb(lightness, 30, -20)
    for (let at = 0; at < 4; at += 1) {
      for (let channel = 0; channel < 3; channel += 1)
        expect(result[at * RGBA + channel]).toBe(
          Math.round(Math.min(1, Math.max(0, expected[channel] ?? 0)) * 255),
        )
      expect(result[at * RGBA + 3]).toBe(90)
    }
  })

  it('leaves a picture grey when the model gives no colour', () => {
    const pixels = solid(3, 3, [40, 200, 90, 255])
    const result = colourisedPicture(pixels, 3, 3, new Float32Array(2 * 16), 4)
    expect(result[0]).toBe(result[1])
    expect(result[1]).toBe(result[2])
  })

  it('refuses a model result that is not two planes of its square', () => {
    expect(() =>
      colourisedPicture(
        solid(2, 2, [0, 0, 0, 255]),
        2,
        2,
        new Float32Array(5),
        4,
      ),
    ).toThrow(RangeError)
  })
})
