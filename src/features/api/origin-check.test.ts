// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { needsOriginCheck } from '@/features/api/origin-check'

const API = 'http://localhost/api/v1/documents'
const KEY = { Authorization: 'Bearer lemonify_abc' }

function request(
  url: string,
  method: string,
  headers: Record<string, string> = {},
): Request {
  return new Request(url, { method, headers })
}

describe('needsOriginCheck', () => {
  it('is for every request that changes something', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(needsOriginCheck(request(API, method))).toBe(true)
    }
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(needsOriginCheck(request(API, method))).toBe(false)
    }
  })

  it('is not for a request to the API with a key, which no browser sends by itself', () => {
    expect(needsOriginCheck(request(API, 'POST', KEY))).toBe(false)
  })

  it('stays for a key where only the cookie counts, and for a name and password a browser does send by itself', () => {
    const signIn = 'http://localhost/api/auth/sign-out'
    expect(needsOriginCheck(request(signIn, 'POST', KEY))).toBe(true)
    const proxied = { Authorization: 'Basic YTpi' }
    expect(needsOriginCheck(request(API, 'POST', proxied))).toBe(true)
  })
})
