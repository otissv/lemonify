import { describe, expect, it } from 'vitest'

import { identityLut } from '@/features/luts/lut'
import { bakeGrid, bakedLut } from '@/features/luts/lut-bake'

describe('working a LUT out from 8-bit pixels', () => {
  it.each([16, 17, 33, 36, 65])(
    'gives the identity exactly on a grid of %i when the pixels come back unchanged',
    (size) => {
      const grid = bakeGrid(size)
      const lut = bakedLut(grid, grid.pixels)

      const identity = identityLut(size)
      expect(lut.size).toBe(size)
      for (const [index, value] of identity.values.entries())
        expect(lut.values[index]).toBeCloseTo(value, 6)
    },
  )

  it('holds every colour once, red changing fastest', () => {
    const { pixels, width, height } = bakeGrid(2)
    expect([width, height]).toEqual([4, 2])
    expect([...pixels.subarray(0, 9)]).toEqual([0, 0, 0, 255, 0, 0, 0, 255, 0])
  })

  it('gives at each grid point the colour the pixels came back as', () => {
    const grid = bakeGrid(17)
    const negated = grid.pixels.map((level) => 255 - level)

    const lut = bakedLut(grid, negated)

    for (const [index, value] of identityLut(17).values.entries())
      expect(lut.values[index]).toBeCloseTo(1 - value, 6)
  })
})
