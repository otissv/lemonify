import { describe, expect, it } from 'vitest'

import { shownInputOf } from '@/features/workflows/shown-input'

describe('shownInputOf', () => {
  it('is nothing when the workflow has no input images', () => {
    expect(shownInputOf([], undefined)).toBeUndefined()
    expect(shownInputOf([], 'gone')).toBeUndefined()
  })

  it('is the last image added until one is chosen', () => {
    expect(shownInputOf(['a', 'b', 'c'], undefined)).toBe('c')
  })

  it('is the chosen image while it is one of the inputs', () => {
    expect(shownInputOf(['a', 'b', 'c'], 'a')).toBe('a')
  })

  it('is the last remaining image once the chosen one is removed', () => {
    expect(shownInputOf(['a', 'b'], 'c')).toBe('b')
  })
})
