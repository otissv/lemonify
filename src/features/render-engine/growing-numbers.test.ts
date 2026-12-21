import { describe, expect, it } from 'vitest'

import { GrowingNumbers } from '@/features/render-engine/growing-numbers'

describe('numbers with room to grow', () => {
  it('shows the numbers added, in order', () => {
    const numbers = new GrowingNumbers()
    expect([...numbers.view()]).toEqual([])
    numbers.add([1, 2])
    numbers.add(new Float32Array([3]))
    expect([...numbers.view()]).toEqual([1, 2, 3])
    expect(numbers.used).toBe(3)
  })

  it('never changes what a view showed while numbers are only added, past the room it had too', () => {
    const numbers = new GrowingNumbers()
    numbers.add([1, 2, 3])
    const early = numbers.view()
    for (let index = 0; index < 1000; index += 1) numbers.add([index])
    expect([...early]).toEqual([1, 2, 3])
    expect(numbers.view()).toHaveLength(1003)
    expect(numbers.view()[1002]).toBe(999)
  })

  it('keeps only the first numbers when cut, adding the next after them', () => {
    const numbers = new GrowingNumbers()
    numbers.add([1, 2, 3, 4])
    numbers.cut(2)
    numbers.add([9])
    expect([...numbers.view()]).toEqual([1, 2, 9])
    numbers.cut(10)
    expect(numbers.used).toBe(3)
  })
})
