import { createHash } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { sha256Hex } from '@/lib/sha256'

describe('sha256Hex', () => {
  it('is the SHA-256 of the text’s UTF-8 bytes, as Node gives it', async () => {
    for (const text of ['', 'lemon', 'ünïcødé ✓']) {
      expect(await sha256Hex(text)).toBe(
        createHash('sha256').update(text).digest('hex'),
      )
    }
  })
})
