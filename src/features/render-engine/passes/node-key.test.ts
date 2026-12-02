import { describe, expect, it } from 'vitest'

import { nodeKey } from '@/features/render-engine/passes/node-key'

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
