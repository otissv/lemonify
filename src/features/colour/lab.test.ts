import { describe, expect, it } from 'vitest'

import { labToLight, lightToLab, luminance } from '@/features/colour/lab'

describe('CIE Lab as libvips converts it', () => {
  it('has white at lightness 100, black at 0, and no colour in either', () => {
    const [white, a, b] = lightToLab(1, 1, 1)
    expect(white).toBeCloseTo(100, 6)
    expect(Math.abs(a)).toBeLessThan(0.02)
    expect(Math.abs(b)).toBeLessThan(0.02)
    expect(lightToLab(0, 0, 0)[0]).toBeCloseTo(0, 6)
    expect(luminance(1, 1, 1)).toBeCloseTo(1, 6)
  })

  it.each([
    [0.2, 0.5, 0.8],
    [0.001, 0.002, 0.0005],
    [-0.3, 0.4, 1.7],
  ])('gives light %f %f %f back, past 0 and 1 too', (red, green, blue) => {
    const light = labToLight(...lightToLab(red, green, blue))
    expect(light[0]).toBeCloseTo(red, 4)
    expect(light[1]).toBeCloseTo(green, 4)
    expect(light[2]).toBeCloseTo(blue, 4)
  })
})
