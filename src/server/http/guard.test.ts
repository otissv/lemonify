import { beforeEach, describe, expect, it } from 'vitest'

import { LimitError, UnauthorizedError } from '../errors'
import { guardRequest } from './guard'
import type { GuardedRequest, HttpRuntime } from './guard'
import { MemoryLogger } from './logger'
import { MemoryRateLimiter } from '../limits/memory-rate-limiter'
import { RATE_LIMITS } from '../limits/rate-limits'
import { unreachableRateLimiter } from '../testing/fakes'

function runtime(actor: { userId: string; name: string } | null): HttpRuntime {
  return {
    auth: { getActor: async () => actor },
    logger: new MemoryLogger(),
    rateLimiter: new MemoryRateLimiter(() => 0),
  }
}

const ANN = { userId: 'u1', name: 'Ann' }
let answer: Headers
let request: GuardedRequest

beforeEach(() => {
  answer = new Headers()
  request = { headers: new Headers(), address: '10.0.0.1', answer }
})

describe('guardRequest', () => {
  it('returns the signed-in User', async () => {
    const actor = { userId: 'u1', name: 'Ann' }
    expect(
      await guardRequest(runtime(actor), request, {
        requireActor: true,
        limit: 'default',
      }),
    ).toEqual(actor)
  })

  it('refuses a caller who is not signed in with 401 semantics', async () => {
    await expect(
      guardRequest(runtime(null), request, {
        requireActor: true,
        limit: 'default',
      }),
    ).rejects.toThrow(UnauthorizedError)
  })

  it('lets a public endpoint through without a User', async () => {
    expect(
      await guardRequest(runtime(null), request, {
        requireActor: false,
        limit: 'default',
      }),
    ).toBeNull()
  })

  it('limits an address before it looks up the session', async () => {
    let lookups = 0
    const guarded: HttpRuntime = {
      auth: {
        getActor: async () => {
          lookups += 1
          return null
        },
      },
      logger: new MemoryLogger(),
      rateLimiter: new MemoryRateLimiter(() => 0),
    }
    const options = { requireActor: true, limit: 'upload' } as const
    for (let i = 0; i < RATE_LIMITS.upload.burst; i += 1) {
      await expect(guardRequest(guarded, request, options)).rejects.toThrow(
        UnauthorizedError,
      )
    }
    const before = lookups
    await expect(guardRequest(guarded, request, options)).rejects.toThrow(
      LimitError,
    )
    expect(lookups).toBe(before)
  })

  it('limits a User across addresses, with a stricter limit for uploads', async () => {
    const actor = { userId: 'u1', name: 'Ann' }
    const guarded = runtime(actor)
    const options = { requireActor: true, limit: 'upload' } as const
    for (let i = 0; i < RATE_LIMITS.upload.burst; i += 1) {
      await guardRequest(
        guarded,
        { ...request, address: `10.0.0.${i}` },
        options,
      )
    }
    await expect(
      guardRequest(guarded, { ...request, address: '10.9.9.9' }, options),
    ).rejects.toThrow(/Too many requests/)
    expect(RATE_LIMITS.upload.burst).toBeLessThan(RATE_LIMITS.default.burst)
  })

  it('still lets a User act after loading as many pictures as allowed', async () => {
    const actor = { userId: 'u1', name: 'Ann' }
    const viewer = runtime(actor)
    const pictures = { requireActor: true, limit: 'picture' } as const
    for (let tile = 0; tile < RATE_LIMITS.picture.burst; tile += 1) {
      await guardRequest(viewer, request, pictures)
    }
    await expect(guardRequest(viewer, request, pictures)).rejects.toThrow(
      LimitError,
    )

    expect(
      await guardRequest(viewer, request, {
        requireActor: true,
        limit: 'default',
      }),
    ).toEqual(actor)
    expect(RATE_LIMITS.picture.burst).toBeGreaterThan(RATE_LIMITS.default.burst)
  })

  it('refuses a stroke past the request limit, since each stroke is a change request of its own (painting decision 15)', async () => {
    const painter = runtime({ userId: 'u1', name: 'Ann' })
    const options = { requireActor: true, limit: 'default' } as const
    for (let stroke = 0; stroke < RATE_LIMITS.default.burst; stroke += 1) {
      await guardRequest(painter, request, options)
    }

    await expect(guardRequest(painter, request, options)).rejects.toThrow(
      LimitError,
    )
  })

  it('says in the answer what is left of the person’s limits', async () => {
    await guardRequest(runtime(ANN), request, {
      requireActor: true,
      limit: 'ai',
    })
    expect(answer.get('RateLimit-Policy')).toBe(
      '"ai";q=60;w=60, "work";q=1200;w=60',
    )
    expect(answer.get('RateLimit')).toBe('"ai";r=59;t=1, "work";r=1180;t=1')
    expect(answer.get('Retry-After')).toBeNull()
  })

  it('refuses more work than a person may cause, whatever kinds of request it comes in, and says when to try again', async () => {
    const guarded = runtime(ANN)
    const send = (address: string, limit: 'ai' | 'default', cost?: number) =>
      guardRequest(
        guarded,
        { ...request, address },
        { requireActor: true, limit, cost },
      )
    await send('10.0.0.2', 'ai', RATE_LIMITS.work.burst)
    await expect(send('10.0.0.3', 'ai')).rejects.toThrow(LimitError)
    expect(answer.get('Retry-After')).toBe('1')
    await expect(send('10.0.0.4', 'default')).rejects.toThrow(LimitError)
    expect(
      await guardRequest(guarded, request, {
        requireActor: true,
        limit: 'picture',
      }),
    ).toEqual(ANN)
  })

  it('lets a signed-in person through while the limits cannot be read, and still refuses a visitor', async () => {
    const options = { requireActor: true, limit: 'default' } as const
    const down = { ...runtime(ANN), rateLimiter: unreachableRateLimiter }
    expect(await guardRequest(down, request, options)).toEqual(ANN)
    await expect(
      guardRequest(
        { ...runtime(null), rateLimiter: unreachableRateLimiter },
        request,
        options,
      ),
    ).rejects.toThrow(UnauthorizedError)
  })
})
