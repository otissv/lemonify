import { beforeEach, describe, expect, it } from 'vitest'

import { guardAuthRequest } from './auth-guard'
import { MemoryRateLimiter } from '../limits/memory-rate-limiter'
import type { RateLimiter } from '../limits/rate-limiter'
import { RATE_LIMITS } from '../limits/rate-limits'
import { unreachableRateLimiter } from '../testing/fakes'

const ADDRESS = '10.0.0.1'

function call(
  route: string,
  body: object | undefined,
  address = ADDRESS,
): Request & { address: string } {
  const request = new Request(`http://localhost:3000/api/auth/${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return Object.assign(request, { address })
}

function guard(limiter: RateLimiter, request: ReturnType<typeof call>) {
  return guardAuthRequest(limiter, request, request.address, answer)
}

let answer: Headers

beforeEach(() => {
  answer = new Headers()
})

describe('guardAuthRequest', () => {
  it('lets ordinary requests through up to the limit for an address, then says to wait', async () => {
    const limiter = new MemoryRateLimiter(() => 0)
    for (let n = 0; n < RATE_LIMITS.auth.burst; n += 1) {
      expect(await guard(limiter, call('sign-in/email', {}))).toBeNull()
    }

    const refused = await guard(limiter, call('sign-in/email', {}))

    expect(refused?.status).toBe(429)
    expect(refused?.headers.get('retry-after')).toBe('2')
    expect(await refused?.json()).toEqual({
      code: 'RATE_LIMITED',
      message: 'Too many requests. Try again in 2 seconds.',
    })
  })

  it('lets the servers of an agent’s app, which ask for many people, ask more often', async () => {
    const limiter = new MemoryRateLimiter(() => 0)
    const routes = ['oauth2/token', 'oauth2/revoke', 'jwks']
    for (let n = 0; n < RATE_LIMITS.agentAuth.burst; n += 1) {
      const route = routes[n % routes.length] ?? ''
      expect(await guard(limiter, call(route, {}))).toBeNull()
    }

    expect((await guard(limiter, call('oauth2/token', {})))?.status).toBe(429)
    expect(await guard(limiter, call('sign-in/email', {}))).toBeNull()
    const discovery = new Request(
      'http://localhost:3000/.well-known/oauth-protected-resource/mcp',
    )
    expect(
      (await guardAuthRequest(limiter, discovery, ADDRESS, answer))?.status,
    ).toBe(429)
  })

  it('counts each address on its own', async () => {
    const limiter = new MemoryRateLimiter(() => 0)
    for (let n = 0; n < RATE_LIMITS.auth.burst; n += 1) {
      await guard(limiter, call('sign-in/email', {}))
    }

    expect(
      await guard(limiter, call('sign-in/email', {}, '10.0.0.2')),
    ).toBeNull()
  })

  it('limits the routes that send email much harder', async () => {
    const limiter = new MemoryRateLimiter(() => 0)
    for (let n = 0; n < RATE_LIMITS.authEmail.burst; n += 1) {
      expect(
        await guard(
          limiter,
          call('request-password-reset', { email: `a${n}@x.com` }),
        ),
      ).toBeNull()
    }

    const refused = await guard(
      limiter,
      call('request-password-reset', { email: 'z@x.com' }),
    )

    expect(refused?.status).toBe(429)
    expect(refused?.headers.get('retry-after')).toBe('180')
  })

  it('limits email about one address however many addresses ask', async () => {
    const limiter = new MemoryRateLimiter(() => 0)
    for (let n = 0; n < RATE_LIMITS.authTarget.burst; n += 1) {
      expect(
        await guard(
          limiter,
          call(
            'request-password-reset',
            { email: 'Victim@x.com' },
            `10.0.0.${n}`,
          ),
        ),
      ).toBeNull()
    }

    const refused = await guard(
      limiter,
      call('send-verification-email', { email: 'victim@x.com' }, '10.9.9.9'),
    )

    expect(refused?.status).toBe(429)
    expect(refused?.headers.get('retry-after')).toBe('1200')
  })

  it('does not count a mistyped password against the address’s email allowance', async () => {
    const limiter = new MemoryRateLimiter(() => 0)
    for (let n = 0; n < RATE_LIMITS.authEmail.burst + 1; n += 1) {
      expect(
        await guard(limiter, call('sign-in/email', { email: 'a@x.com' })),
      ).toBeNull()
    }
  })

  it('does not stop a request with no readable body; Better Auth refuses it', async () => {
    const limiter = new MemoryRateLimiter(() => 0)

    expect(
      await guard(limiter, call('request-password-reset', undefined)),
    ).toBeNull()
  })

  it('leaves the request’s body readable for Better Auth', async () => {
    const limiter = new MemoryRateLimiter(() => 0)
    const request = call('request-password-reset', { email: 'a@x.com' })

    await guard(limiter, request)

    expect(await request.json()).toEqual({ email: 'a@x.com' })
  })

  it('says in the answer what is left', async () => {
    await guard(new MemoryRateLimiter(() => 0), call('sign-in/email', {}))
    expect(answer.get('RateLimit')).toBe('"auth";r=29;t=2')
  })

  it('refuses signing in and sending email while the limits cannot be read, since nothing would slow a guess', async () => {
    for (const route of ['sign-in/email', 'request-password-reset']) {
      const refused = await guard(unreachableRateLimiter, call(route, {}))
      expect(refused?.status).toBe(503)
      expect(refused?.headers.get('retry-after')).toBe('5')
      expect((await refused?.json())?.code).toBe('UNAVAILABLE')
    }
  })

  it('still says who is signed in, and signs them out, while the limits cannot be read', async () => {
    const session = new Request('http://localhost:3000/api/auth/get-session')
    expect(
      await guardAuthRequest(unreachableRateLimiter, session, ADDRESS, answer),
    ).toBeNull()
    expect(await guard(unreachableRateLimiter, call('sign-out', {}))).toBeNull()
  })

  it('keeps no email address in the store', async () => {
    const subjects: string[] = []
    const memory = new MemoryRateLimiter(() => 0)
    const recording: RateLimiter = {
      take: (subject, charges) => {
        subjects.push(subject)
        return memory.take(subject, charges)
      },
    }
    await guard(recording, call('request-password-reset', { email: 'a@x.com' }))
    expect(subjects).toHaveLength(3)
    expect(subjects.join()).not.toContain('a@x.com')
  })
})
