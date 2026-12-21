import { describe, expect, it } from 'vitest'

import {
  sharpColour,
  tintOf,
} from '@/features/render-engine/versions/sharp/sharp-colour'

describe('a colour as Sharp reads it', () => {
  it('reads hex, with its alpha as a whole level', () => {
    expect(sharpColour('#336699cc')).toEqual({
      r: 51,
      g: 102,
      b: 153,
      alpha: 204,
    })
    expect(sharpColour('#f008')).toEqual({ r: 255, g: 0, b: 0, alpha: 136 })
    expect(sharpColour('#ff0000')).toEqual({ r: 255, g: 0, b: 0, alpha: 255 })
  })

  it('reads an object, its alpha rounded to a whole level and its channels kept as they are', () => {
    expect(sharpColour({ r: 10.6, g: 20, b: 30, alpha: 0.333 })).toEqual({
      r: 10.6,
      g: 20,
      b: 30,
      alpha: 85,
    })
    expect(sharpColour({ r: 10, g: 20, b: 30 })).toMatchObject({ alpha: 255 })
  })

  it('reads the CSS colour names', () => {
    expect(sharpColour('teal')).toEqual({ r: 0, g: 128, b: 128, alpha: 255 })
    expect(sharpColour('rebeccapurple')).toEqual({
      r: 102,
      g: 51,
      b: 153,
      alpha: 255,
    })
  })

  it('turns down what it cannot read as Sharp does, so the server draws it', () => {
    expect(sharpColour('rgb(10, 20, 30)')).toBeUndefined()
    expect(sharpColour('hsl(10, 20%, 30%)')).toBeUndefined()
    expect(sharpColour('not a colour')).toBeUndefined()
    expect(sharpColour(12)).toBeUndefined()
  })
})

describe('a tint as libvips takes it', () => {
  it('is the colour in Lab, D65, and its strength', () => {
    const red = tintOf({ r: 255, g: 0, b: 0, alpha: 255 })
    expect(red.a).toBeCloseTo(80.1, 1)
    expect(red.b).toBeCloseTo(67.2, 1)
    expect(red.strength).toBe(1)
  })

  it('is grey for a grey colour, and as strong as its alpha', () => {
    const grey = tintOf({ r: 128, g: 128, b: 128, alpha: 51 })
    expect(Math.abs(grey.a)).toBeLessThan(0.01)
    expect(Math.abs(grey.b)).toBeLessThan(0.01)
    expect(grey.strength).toBeCloseTo(0.2, 10)
  })
})
