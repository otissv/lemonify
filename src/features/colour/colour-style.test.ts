import { describe, expect, it } from 'vitest'

import { checkerboard, colourOverChecker, cssColour } from './colour-style'

describe('colour styles', () => {
  it('writes a colour as CSS', () => {
    expect(cssColour({ r: 1, g: 2, b: 3, alpha: 0.5 })).toBe(
      'rgba(1, 2, 3, 0.5)',
    )
  })

  it('shows a colour over the checkerboard, or the checkerboard alone', () => {
    expect(colourOverChecker(undefined, 8)).toBe(checkerboard(8))
    expect(colourOverChecker({ r: 1, g: 2, b: 3, alpha: 1 }, 12)).toBe(
      `linear-gradient(rgba(1, 2, 3, 1), rgba(1, 2, 3, 1)), ${checkerboard(12)}`,
    )
  })
})
