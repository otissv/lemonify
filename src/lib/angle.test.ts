import { describe, expect, it } from 'vitest'

import { isWholeTurn, radians, turnPoint } from './angle'

describe('angles', () => {
  it('knows a whole turn, either way', () => {
    expect(isWholeTurn(0)).toBe(true)
    expect(isWholeTurn(720)).toBe(true)
    expect(isWholeTurn(-360)).toBe(true)
    expect(isWholeTurn(90)).toBe(false)
  })

  it('writes degrees as radians', () => {
    expect(radians(180)).toBeCloseTo(Math.PI)
  })

  it('turns a point clockwise on screen', () => {
    const turned = turnPoint({ x: 1, y: 0 }, 90)
    expect(turned.x).toBeCloseTo(0)
    expect(turned.y).toBeCloseTo(1)
    expect(turnPoint({ x: 3, y: 4 }, 360)).toEqual({ x: 3, y: 4 })
  })
})
