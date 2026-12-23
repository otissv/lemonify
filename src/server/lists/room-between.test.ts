import { describe, expect, it } from 'vitest'

import { roomBetween } from './room-between.ts'

describe('roomBetween', () => {
  it.each([
    [undefined, undefined, 0],
    [undefined, 4, 3],
    [4, undefined, 5],
    [1, 2, 1.5],
    [-1, 1, 0],
  ])('between %s and %s is %s', (before, after, expected) => {
    expect(roomBetween(before, after)).toBe(expected)
  })

  it('has none between two that are the same or next to each other', () => {
    expect(roomBetween(1, 1)).toBeNull()
    expect(roomBetween(1, 1 + Number.EPSILON)).toBeNull()
  })
})
