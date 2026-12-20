import { describe, expect, it } from 'vitest'

import { identityLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'
import { LutTrait, describeLut } from '@/features/luts/lut-traits'

type Colour = [number, number, number]

/** A 3D LUT that changes each colour as told. */
function lutOf(change: (colour: Colour) => Colour): Lut {
  const lut = identityLut(9)
  for (let at = 0; at < lut.values.length; at += 3) {
    const [red, green, blue] = lut.values.subarray(at, at + 3)
    lut.values.set(change([red ?? 0, green ?? 0, blue ?? 0]), at)
  }
  return lut
}

const luma = ([r, g, b]: Colour): number => 0.2126 * r + 0.7152 * g + 0.0722 * b

const each = (change: (value: number) => number) =>
  lutOf(([r, g, b]) => [change(r), change(g), change(b)])

const saturate = (amount: number) =>
  lutOf((colour) => {
    const grey = luma(colour)
    const [r, g, b] = colour
    const move = (value: number) => grey + (value - grey) * amount
    return [move(r), move(g), move(b)]
  })

describe('describing a LUT by its colour', () => {
  it.each<[string, LutTrait, Lut]>([
    ['changes nothing', LutTrait.Natural, identityLut(9)],
    ['warms', LutTrait.Warm, lutOf(([r, g, b]) => [r + 0.08, g, b - 0.08])],
    ['cools', LutTrait.Cool, lutOf(([r, g, b]) => [r - 0.08, g, b + 0.08])],
    ['lifts the blacks', LutTrait.Faded, each((v) => 0.18 + v * 0.82)],
    [
      'adds contrast',
      LutTrait.HighContrast,
      each((v) => (v - 0.5) * 1.5 + 0.5),
    ],
    ['drains colour', LutTrait.Muted, saturate(0.5)],
    ['adds colour', LutTrait.Vivid, saturate(1.6)],
    ['removes colour', LutTrait.Monochrome, saturate(0)],
    [
      'splits shadows and highlights',
      LutTrait.TealOrange,
      lutOf(([r, g, b]) => {
        const lean = (luma([r, g, b]) - 0.5) * 0.3
        return [r + lean, g, b - lean]
      }),
    ],
  ])('files a LUT that %s', (_, trait, lut) => {
    expect(describeLut(lut).trait).toBe(trait)
  })

  it('names a LUT by its two strongest traits and describes it in a sentence', () => {
    const lut = lutOf(([r, g, b]) => [
      0.2 + (r + 0.06) * 0.8,
      0.2 + g * 0.8,
      0.2 + (b - 0.06) * 0.8,
    ])

    const { phrase, description } = describeLut(lut)

    expect(phrase).toBe('Faded warm')
    expect(description).toMatch(/^Lifted blacks, warm cast.*\.$/)
  })

  it('describes a LUT that changes nothing', () => {
    expect(describeLut(identityLut(9))).toMatchObject({
      phrase: 'Natural',
      description: 'Colours close to the original.',
    })
  })
})
