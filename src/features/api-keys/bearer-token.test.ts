import { describe, expect, it } from 'vitest'

import { bearerToken } from '@/features/api-keys/bearer-token'

describe('bearerToken', () => {
  it('reads the key, however the scheme is written', () => {
    for (const value of ['Bearer abc', 'bearer abc', 'BEARER   abc']) {
      expect(bearerToken(new Headers({ Authorization: value }))).toBe('abc')
    }
  })

  it('gives all of what is there, so a mistake is refused and not passed over', () => {
    expect(bearerToken(new Headers({ Authorization: 'Bearer a b' }))).toBe(
      'a b',
    )
  })

  it('finds none without the header, or for another scheme', () => {
    expect(bearerToken(new Headers())).toBeNull()
    for (const value of ['Basic YTpi', 'abc', 'Bearer', 'Bearerabc']) {
      expect(bearerToken(new Headers({ Authorization: value }))).toBeNull()
    }
  })
})
