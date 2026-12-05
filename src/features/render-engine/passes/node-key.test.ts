import { describe, expect, it } from 'vitest'

import {
  nodeKey,
  NumbersKey,
  numbersKey,
} from '@/features/render-engine/passes/node-key'

describe('nodeKey', () => {
  it('names the same parts the same way every time, in 32 hex digits', () => {
    const key = nodeKey('picture', 'resize:20x10')
    expect(key).toMatch(/^[0-9a-f]{32}$/)
    expect(nodeKey('picture', 'resize:20x10')).toBe(key)
  })

  it('names different parts differently, however the text is split', () => {
    const keys = new Set([
      nodeKey('ab', 'c'),
      nodeKey('a', 'bc'),
      nodeKey('abc'),
      nodeKey('abc', ''),
      nodeKey('picture', 'resize:20x10'),
      nodeKey('picture', 'resize:10x20'),
    ])
    expect(keys.size).toBe(6)
  })
})

describe('numbersKey', () => {
  it('names the same numbers the same way every time, in 32 hex digits, whatever array holds them', () => {
    const key = numbersKey(new Float32Array([1, 2.5, -3]))
    expect(key).toMatch(/^[0-9a-f]{32}$/)
    expect(numbersKey(new Float32Array([1, 2.5, -3]))).toBe(key)
    const within = new Float32Array([9, 1, 2.5, -3, 9]).buffer
    expect(numbersKey(new Float32Array(within, 4, 3))).toBe(key)
  })

  it('names different numbers differently: another value, another order, or more of them', () => {
    const keys = new Set([
      numbersKey(new Float32Array([1, 2.5, -3])),
      numbersKey(new Float32Array([1, 2.5, -3.0000002])),
      numbersKey(new Float32Array([2.5, 1, -3])),
      numbersKey(new Float32Array([1, 2.5, -3, 0])),
      numbersKey(new Float32Array([1, 2.5])),
      numbersKey(new Float32Array([])),
      numbersKey(new Float32Array([0])),
    ])
    expect(keys.size).toBe(7)
  })
})

describe('NumbersKey', () => {
  it('names numbers added a few at a time as numbersKey names them all at once, at every point along the way', () => {
    const all = new Float32Array([1, 2.5, -3, 4, 5, 6])
    const growing = new NumbersKey()
    expect(growing.name()).toBe(numbersKey(new Float32Array([])))
    growing.add(all.subarray(0, 2))
    expect(growing.name()).toBe(numbersKey(all.slice(0, 2)))
    growing.add(all.subarray(2, 3))
    growing.add(all.subarray(3))
    expect(growing.name()).toBe(numbersKey(all))
    expect(growing.name()).toBe(numbersKey(all))
  })
})
