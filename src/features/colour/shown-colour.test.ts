import { describe, expect, it } from 'vitest'

import {
  canvasPointProblem,
  canvasShare,
  pixelAt,
  shownColour,
} from './shown-colour'

const CANVAS = { width: 64, height: 48 }

describe('the colour shown at a point (agent painting decision 5)', () => {
  it('is the pixel opaque, whatever its alpha, as the eyedropper takes it', () => {
    expect(shownColour([10, 20, 30, 255])).toEqual({
      r: 10,
      g: 20,
      b: 30,
      alpha: 1,
    })
    expect(shownColour([10, 20, 30, 1])).toEqual({
      r: 10,
      g: 20,
      b: 30,
      alpha: 1,
    })
  })

  it('is nothing where the picture is transparent', () => {
    expect(shownColour([10, 20, 30, 0])).toBeUndefined()
  })
})

describe('a point on the canvas', () => {
  it('is fine anywhere from the top left corner up to, not on, the far edges', () => {
    expect(canvasPointProblem({ x: 0, y: 0 }, CANVAS)).toBeUndefined()
    expect(canvasPointProblem({ x: 63.5, y: 47.9 }, CANVAS)).toBeUndefined()
  })

  it('is refused off the canvas, naming the canvas size', () => {
    for (const at of [
      { x: 64, y: 10 },
      { x: 10, y: 48 },
      { x: -1, y: 10 },
      { x: 10, y: -0.5 },
    ]) {
      expect(canvasPointProblem(at, CANVAS)).toBe(
        `The point ${at.x},${at.y} is outside the canvas, which is 64 × 48 pixels: x goes from 0 up to 64 and y from 0 up to 48.`,
      )
    }
  })

  it('is a share of the canvas, which finds the same pixel in a picture of any size', () => {
    const share = canvasShare({ x: 16, y: 36 }, CANVAS)

    expect(share).toEqual({ x: 0.25, y: 0.75 })
    expect(pixelAt(share, CANVAS)).toEqual({ x: 16, y: 36 })
    expect(pixelAt(share, { width: 32, height: 24 })).toEqual({ x: 8, y: 18 })
  })
})

describe('the pixel under a share of a picture', () => {
  it('is the one the share falls in, kept inside the picture', () => {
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
