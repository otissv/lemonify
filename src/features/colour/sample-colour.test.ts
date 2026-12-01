import { describe, expect, it } from 'vitest'

import { pixelAt } from './sample-colour'

describe('sampling the picture', () => {
  it('finds the pixel under a point given as a share of the picture, kept inside it', () => {
    expect(pixelAt({ x: 0.5, y: 0.25 }, { width: 10, height: 8 })).toEqual({
      x: 5,
      y: 2,
    })
    expect(pixelAt({ x: 1, y: 1 }, { width: 10, height: 8 })).toEqual({
      x: 9,
      y: 7,
    })
    expect(pixelAt({ x: -0.2, y: 0 }, { width: 10, height: 8 })).toEqual({
      x: 0,
      y: 0,
    })
  })
})
