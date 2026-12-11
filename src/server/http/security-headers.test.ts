import { describe, expect, it } from 'vitest'

import {
  applySecurityHeaders,
  createNonce,
  securityHeaders,
} from './security-headers.ts'

const PRODUCTION = {
  nonce: 'abc123',
  realtimeUrl: 'wss://lemonify.test:4001/realtime',
  secure: true,
  development: false,
}

function directives(policy: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const part of policy.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/)
    if (name) map.set(name, values.join(' '))
  }
  return map
}

describe('securityHeaders', () => {
  it('sets the standard hardening headers', () => {
    const headers = securityHeaders(PRODUCTION)
    expect(headers['X-Content-Type-Options']).toBe('nosniff')
    expect(headers['X-Frame-Options']).toBe('DENY')
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
    expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin')
    expect(headers['Permissions-Policy']).toContain('camera=()')
  })

  it('locks scripts to the nonce in production', () => {
    const csp = directives(
      securityHeaders(PRODUCTION)['Content-Security-Policy'],
    )
    expect(csp.get('script-src')).toBe(
      "'self' 'nonce-abc123' 'strict-dynamic' 'wasm-unsafe-eval'",
    )
    expect(csp.get('script-src')).not.toContain('unsafe-inline')
    expect(csp.get('default-src')).toBe("'self'")
    expect(csp.get('object-src')).toBe("'none'")
    expect(csp.get('base-uri')).toBe("'self'")
    expect(csp.get('frame-ancestors')).toBe("'none'")
    expect(csp.get('form-action')).toBe("'self'")
  })

  it('allows the realtime socket and local blobs', () => {
    const csp = directives(
      securityHeaders(PRODUCTION)['Content-Security-Policy'],
    )
    expect(csp.get('connect-src')).toBe(
      "'self' wss://lemonify.test:4001 blob: data:",
    )
    expect(csp.get('img-src')).toBe("'self' blob: data:")
    expect(csp.get('worker-src')).toBe("'self' blob:")
  })

  it('sends HSTS only over https', () => {
    expect(securityHeaders(PRODUCTION)['Strict-Transport-Security']).toBe(
      'max-age=63072000; includeSubDomains',
    )
    expect(
      securityHeaders({ ...PRODUCTION, secure: false })[
        'Strict-Transport-Security'
      ],
    ).toBeUndefined()
  })

  it('lets the Vite dev server run its inline scripts and hot reload', () => {
    const csp = directives(
      securityHeaders({ ...PRODUCTION, development: true })[
        'Content-Security-Policy'
      ],
    )
    expect(csp.get('script-src')).toBe(
      "'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'",
    )
    expect(csp.get('connect-src')).toContain('ws:')
  })
})

describe('createNonce', () => {
  it('is random base64 of 16 bytes', () => {
    const first = createNonce()
    expect(first).toMatch(/^[A-Za-z0-9+/]{22}==$/)
    expect(createNonce()).not.toBe(first)
  })
})

describe('applySecurityHeaders', () => {
  it('adds the headers and keeps the body and status', async () => {
    const response = applySecurityHeaders(
      new Response('hello', { status: 201 }),
      securityHeaders(PRODUCTION),
    )
    expect(response.status).toBe(201)
    expect(await response.text()).toBe('hello')
    expect(response.headers.get('x-frame-options')).toBe('DENY')
  })

  it('keeps a stricter policy a response already set', () => {
    const response = applySecurityHeaders(
      new Response('x', {
        headers: { 'Content-Security-Policy': "default-src 'none'; sandbox" },
      }),
      securityHeaders(PRODUCTION),
    )
    expect(response.headers.get('content-security-policy')).toBe(
      "default-src 'none'; sandbox",
    )
  })

  it('works on a response whose headers cannot be changed', () => {
    const locked = Response.redirect('https://lemonify.test/', 302)
    const response = applySecurityHeaders(locked, securityHeaders(PRODUCTION))
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('https://lemonify.test/')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  })
})
