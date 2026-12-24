// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { authRouteName } from './auth-route-name.ts'

describe('what a sign-in request is counted as', () => {
  it.each([
    '/api/auth/sign-in/email',
    '/api/auth/get-session',
    '/api/auth/oauth2/token',
  ])('is %s itself', (path) => {
    expect(authRouteName(path)).toBe(path)
  })

  it('is one name for every address that says how to sign in', () => {
    expect(authRouteName('/.well-known/oauth-authorization-server')).toBe(
      '/.well-known/*',
    )
  })

  it('is one name for the rest, so a stranger cannot add names without end', () => {
    for (const path of ['/api/auth/reset-password/abc', '/api/auth/x1']) {
      expect(authRouteName(path)).toBe('/api/auth/*')
    }
  })
})
