import { describe, expect, it } from 'vitest'

import { dabsAlong, MAX_DABS_PER_STROKE } from '@/features/painting/dabs'

describe('the dabs along a stroke', () => {
  it('starts with a dab at the first point', () => {
    expect(dabsAlong([[5, 6, 1]], { size: 10, spacing: 25 })).toEqual([
      [5, 6, 5],
    ])
  })

  it('spaces dabs by the spacing, a share of the size, carrying the remainder over the corners', () => {
    const dabs = dabsAlong(
      [
        [0, 0, 1],
        [3, 0, 1],
        [3, 4, 1],
      ],
      { size: 10, spacing: 25 },
    )

    expect(dabs).toEqual([
      [0, 0, 5],
      [2.5, 0, 5],
      [3, 2, 5],
    ])
  })

  it('narrows each dab with the pressure, never below a twentieth of the brush', () => {
    const dabs = dabsAlong(
      [
        [0, 0, 0],
        [10, 0, 1],
      ],
      { size: 10, spacing: 50 },
    )

    expect(dabs.map(([, , radius]) => radius)).toEqual([0.25, 2.5, 5])
  })

  it('spaces the dabs of a long stroke further apart, so it is drawn with at most the most dabs allowed', () => {
    const dabs = dabsAlong(
      [
        [0, 0, 1],
        [1_000_000, 0, 1],
      ],
      { size: 1, spacing: 1 },
    )

    expect(dabs.length).toBeLessThanOrEqual(MAX_DABS_PER_STROKE)
    expect(dabs.length).toBeGreaterThan(MAX_DABS_PER_STROKE - 2)
  })
})
