import { describe, expect, it } from 'vitest'

import { parseColourText } from './colour-text'

describe('a colour typed as text', () => {
  it('reads three numbers after rgb, with an optional opacity from 0 to 1, spaces dropped', () => {
    expect(parseColourText('rgb 255, 255, 255')).toEqual({
      r: 255,
      g: 255,
      b: 255,
      alpha: 1,
    })
    expect(parseColourText('rgb255,255,255,0.5')).toEqual({
      r: 255,
      g: 255,
      b: 255,
      alpha: 0.5,
    })
    expect(parseColourText(' RGB 10 , 20 ,30 ')).toEqual({
      r: 10,
      g: 20,
      b: 30,
      alpha: 1,
    })
  })

  it('reads hue, saturation and brightness after hsb, spaces dropped', () => {
    const peach = { r: 255, g: 165, b: 130, alpha: 1 }
    expect(parseColourText('HSB17 ,49, 100')).toEqual(peach)
    expect(parseColourText('HSB17,49,100')).toEqual(peach)
    expect(parseColourText('HSB 17 ,49, 100')).toEqual(peach)
    expect(parseColourText('hsb 0, 100, 100, 0.25')).toEqual({
      r: 255,
      g: 0,
      b: 0,
      alpha: 0.25,
    })
  })

  it('reads hex with or without opacity', () => {
    expect(parseColourText('#ffffff')).toEqual({
      r: 255,
      g: 255,
      b: 255,
      alpha: 1,
    })
    expect(parseColourText('#ffffff80')).toEqual({
      r: 255,
      g: 255,
      b: 255,
      alpha: 128 / 255,
    })
    expect(parseColourText('#F80')).toEqual({ r: 255, g: 136, b: 0, alpha: 1 })
  })

  it('reads a colour name', () => {
    expect(parseColourText('red')).toEqual({ r: 255, g: 0, b: 0, alpha: 1 })
    expect(parseColourText('Rebecca Purple')).toEqual({
      r: 102,
      g: 51,
      b: 153,
      alpha: 1,
    })
  })

  it('refuses anything out of range or not a colour', () => {
    for (const text of [
      '',
      '   ',
      'nonsense',
      'rgb',
      'rgb1,2',
      'rgb1,2,3,4,5',
      'rgb256,0,0',
      'rgb-1,0,0',
      'rgb1,2,3,2',
      'rgba,b,c',
      'rgb1,,3',
      'hsb361,0,0',
      'hsb0,101,0',
      'hsb0,0,101',
      '#ff',
      '#gggggg',
      '{"r":1,"g":2,"b":3}',
    ]) {
      expect(parseColourText(text), text).toBeUndefined()
    }
  })
})
