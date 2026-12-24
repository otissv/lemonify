// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { isPage } from './page-route-name.ts'

describe('what is counted as a page', () => {
  it('is every address the API, signing in and agents do not have, which count their own', () => {
    for (const path of ['/', '/library', '/documents/abc', '/apis', '/x']) {
      expect(isPage(path), path).toBe(true)
    }
    for (const path of [
      '/api/v1/documents',
      '/api/auth/sign-in/email',
      '/mcp',
      '/.well-known/jwks.json',
      '/health',
      '/metrics',
    ]) {
      expect(isPage(path), path).toBe(false)
    }
  })
})
