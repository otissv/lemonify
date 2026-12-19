import { describe, expect, it } from 'vitest'

import { identityLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'
import { LutInput, applyLut, sampleLut } from '@/features/luts/lut-lookup'

/** A size 2 LUT whose output is given by each corner. */
function corners(corner: (r: number, g: number, b: number) => number[]): Lut {
  const values: number[] = []
  for (const b of [0, 1])
    for (const g of [0, 1])
      for (const r of [0, 1]) values.push(...corner(r, g, b))
  return { ...identityLut(2), values: Float32Array.from(values) }
}

const INVERT = corners((r, g, b) => [1 - r, 1 - g, 1 - b])

describe('sampleLut', () => {
  it('interpolates a 3D LUT inside one tetrahedron, not across the cell', () => {
    // Only the white corner is lit: tetrahedral weighs it by the smallest
    // fraction, where trilinear would give the product of all three.
    const white = corners((r, g, b) => (r && g && b ? [1, 1, 1] : [0, 0, 0]))
    expect(sampleLut(white, 0.9, 0.5, 0.25)).toEqual([0.25, 0.25, 0.25])
  })

  it.each([
    [0.9, 0.5, 0.2],
    [0.9, 0.2, 0.5],
    [0.5, 0.9, 0.2],
    [0.2, 0.9, 0.5],
    [0.5, 0.2, 0.9],
    [0.2, 0.5, 0.9],
    [0.4, 0.4, 0.4],
  ])('gives back %f %f %f from the identity', (r, g, b) => {
    const out = sampleLut(identityLut(5), r, g, b)
    expect(out[0]).toBeCloseTo(r, 6)
    expect(out[1]).toBeCloseTo(g, 6)
    expect(out[2]).toBeCloseTo(b, 6)
  })

  it('clamps to the domain and scales by it', () => {
    const wide: Lut = { ...identityLut(3), domainMax: [2, 2, 2] }
    expect(sampleLut(wide, 1, 4, -1)).toEqual([0.5, 1, 0])
  })

  it('reads a 1D LUT as a curve for each channel', () => {
    const curve: Lut = {
      dimension: 1,
      size: 3,
      domainMin: [0, 0, 0],
      domainMax: [1, 1, 1],
      values: Float32Array.from([0, 1, 0, 0.5, 0.5, 0, 1, 0, 1]),
    }
    expect(sampleLut(curve, 0.25, 0.25, 0.75)).toEqual([0.25, 0.75, 0.5])
  })
})

describe('applyLut', () => {
  const pixels = Uint8Array.from([255, 0, 64, 128, 10, 20, 30, 255])

  it('looks up every pixel and keeps alpha', () => {
    expect([...applyLut(pixels, INVERT, LutInput.Srgb)]).toEqual([
      0, 255, 191, 128, 245, 235, 225, 255,
    ])
    expect(pixels[0]).toBe(255)
  })

  it('changes nothing with the identity, in sRGB or linear', () => {
    const ramp = new Uint8Array(256 * 4)
    for (let level = 0; level < 256; level += 1)
      ramp.set([level, level, level, 255], level * 4)
    expect(applyLut(ramp, identityLut(17), LutInput.Srgb)).toEqual(ramp)
    expect(applyLut(ramp, identityLut(17), LutInput.Linear)).toEqual(ramp)
  })

  it('looks a linear LUT up with linear light and encodes the answer', () => {
    // sRGB 188 is linear 0.5029; inverted 0.4971 encodes to 187.
    const grey = Uint8Array.from([188, 188, 188, 255])
    expect([...applyLut(grey, INVERT, LutInput.Linear)]).toEqual([
      187, 187, 187, 255,
    ])
  })

  it('clamps outputs outside 0 to 1', () => {
    const hot = corners(() => [4, -1, 0.5])
    expect([...applyLut(pixels, hot, LutInput.Srgb)].slice(0, 3)).toEqual([
      255, 0, 128,
    ])
  })
})
