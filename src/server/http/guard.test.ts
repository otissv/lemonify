import { beforeEach, describe, expect, it } from 'vitest'

import { KeyAccess } from '@/features/api-keys/api-key'

import type { Actor } from '../domain/actor'
import type { KeyHolder } from '../domain/key-holder'
import { LimitError, UnauthorizedError } from '../errors'
import { guardAddress, guardUser } from './guard'
import type { GuardOptions, GuardedRequest, HttpRuntime } from './guard'
import { MemoryLogger } from './logger'
import { MemoryRateLimiter } from '../limits/memory-rate-limiter'
import { RATE_LIMITS } from '../limits/rate-limits'
import { RequestMetrics } from '../metrics/request-metrics'
import { unreachableRateLimiter } from '../testing/fakes'

const NO_KEYS = { holderOf: async () => null }

function runtime(actor: { userId: string; name: string } | null): HttpRuntime {
  return {
    auth: { getActor: async () => actor },
    keys: NO_KEYS,
    logger: new MemoryLogger(),
    metrics: new RequestMetrics(),
    rateLimiter: new MemoryRateLimiter(() => 0),
  }
}

/** A request as the API checks it: its address first, then who sent it. */
async function guardRequest(
  checked: HttpRuntime,
  asked: GuardedRequest,
  options: GuardOptions,
): Promise<Actor> {
  await guardAddress(checked, asked, options.limit)
  return (await guardUser(checked, asked, options)).actor
}

const ANN = { userId: 'u1', name: 'Ann' }
let answer: Headers
let request: GuardedRequest

beforeEach(() => {
  answer = new Headers()
  request = { headers: new Headers(), address: '10.0.0.1', answer }
})

describe('the checks of a request', () => {
  it('returns the signed-in User', async () => {
    const actor = { userId: 'u1', name: 'Ann' }
    expect(
      await guardRequest(runtime(actor), request, {
        limit: 'default',
      }),
    ).toEqual(actor)
  })

  it('refuses a caller who is not signed in with 401 semantics', async () => {
    await expect(
      guardRequest(runtime(null), request, {
        limit: 'default',
      }),
    ).rejects.toThrow(UnauthorizedError)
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
      keys: NO_KEYS,
      logger: new MemoryLogger(),
      metrics: new RequestMetrics(),
      rateLimiter: new MemoryRateLimiter(() => 0),
    }
    const options = { limit: 'upload' } as const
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
    const options = { limit: 'upload' } as const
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
    const pictures = { limit: 'picture' } as const
    for (let tile = 0; tile < RATE_LIMITS.picture.burst; tile += 1) {
      await guardRequest(viewer, request, pictures)
    }
    await expect(guardRequest(viewer, request, pictures)).rejects.toThrow(
      LimitError,
    )

    expect(
      await guardRequest(viewer, request, {
        limit: 'default',
      }),
    ).toEqual(actor)
    expect(RATE_LIMITS.picture.burst).toBeGreaterThan(RATE_LIMITS.default.burst)
  })

  it('refuses a stroke past the request limit, since each stroke is a change request of its own (painting decision 15)', async () => {
    const painter = runtime({ userId: 'u1', name: 'Ann' })
    const options = { limit: 'default' } as const
    for (let stroke = 0; stroke < RATE_LIMITS.default.burst; stroke += 1) {
      await guardRequest(painter, request, options)
    }

    await expect(guardRequest(painter, request, options)).rejects.toThrow(
      LimitError,
    )
  })

  it('says in the answer what is left of the person’s limits', async () => {
    await guardRequest(runtime(ANN), request, {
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
      guardRequest(guarded, { ...request, address }, { limit, cost })
    await send('10.0.0.2', 'ai', RATE_LIMITS.work.burst)
    await expect(send('10.0.0.3', 'ai')).rejects.toThrow(LimitError)
    expect(answer.get('Retry-After')).toBe('1')
    await expect(send('10.0.0.4', 'default')).rejects.toThrow(LimitError)
    expect(
      await guardRequest(guarded, request, {
        limit: 'picture',
      }),
    ).toEqual(ANN)
  })

  it('lets a signed-in person through while the limits cannot be read, and still refuses a visitor', async () => {
    const options = { limit: 'default' } as const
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

describe('the checks of a request with an API key', () => {
  const BOB = { userId: 'u2', name: 'Bob' }
  const HOLDERS: Readonly<Record<string, KeyHolder>> = {
    reads: { actor: ANN, keyId: 'k1', name: 'Reader', access: KeyAccess.Read },
    all: { actor: ANN, keyId: 'k2', name: 'Script', access: KeyAccess.Full },
  }

  /** A server on which Bob is signed in with a cookie, and Ann made two keys. */
  function withKeys(): HttpRuntime {
    return {
      ...runtime(BOB),
      keys: { holderOf: async (token) => HOLDERS[token] ?? null },
    }
  }

  function asked(key: string, address = '10.0.0.1'): GuardedRequest {
    const headers = new Headers({ Authorization: `Bearer ${key}` })
    return { headers, address, answer }
  }

  it('acts for the person who made the key, whoever the cookie is of', async () => {
    expect(
      await guardRequest(withKeys(), asked('all'), { limit: 'default' }),
    ).toEqual(ANN)
  })

  it('says what the request came through: the key by its name, or the website', async () => {
    const options = { limit: 'default' } as const
    const withKey = await guardUser(withKeys(), asked('all'), options)
    expect(withKey.caller).toEqual({
      through: 'api-key',
      by: { id: 'k2', name: 'Script' },
    })
    const signedIn = await guardUser(withKeys(), request, options)
    expect(signedIn.caller).toEqual({ through: 'website', by: null })
  })

  it('refuses a wrong key and never falls back on the cookie', async () => {
    const refused = guardRequest(withKeys(), asked('nope'), {
      limit: 'default',
      isRead: true,
    })
    await expect(refused).rejects.toBeInstanceOf(UnauthorizedError)
    await expect(refused).rejects.toMatchObject({ code: 'invalid_api_key' })
    expect(answer.get('WWW-Authenticate')).toBe('Bearer')
  })

  it('lets a read only key read and do nothing else', async () => {
    const guarded = withKeys()
    expect(
      await guardRequest(guarded, asked('reads'), {
        limit: 'default',
        isRead: true,
      }),
    ).toEqual(ANN)
    await expect(
      guardRequest(guarded, asked('reads'), { limit: 'default' }),
    ).rejects.toMatchObject({ kind: 'forbidden', code: 'read_only_key' })
  })

  it('lets no key do what only the person may, reading included', async () => {
    const options = {
      limit: 'default',
      isRead: true,
      isPersonOnly: true,
    } as const
    for (const key of ['reads', 'all']) {
      await expect(
        guardRequest(withKeys(), asked(key), options),
      ).rejects.toMatchObject({ kind: 'forbidden', code: 'person_only' })
    }
    expect(await guardRequest(withKeys(), request, options)).toEqual(BOB)
  })

  it('gives each key limits of its own, apart from the person’s', async () => {
    const guarded = { ...withKeys(), auth: { getActor: async () => ANN } }
    const options = { limit: 'upload' } as const
    for (let sent = 0; sent < RATE_LIMITS.upload.burst; sent += 1) {
      await guardRequest(guarded, asked('all', `10.0.1.${sent}`), options)
    }
    await expect(
      guardRequest(guarded, asked('all', '10.0.2.1'), options),
    ).rejects.toMatchObject({ code: 'rate_limited' })
    for (const other of [
      asked('reads', '10.0.2.2'),
      { ...request, address: '10.0.2.3' },
    ]) {
      expect(
        await guardRequest(guarded, other, { ...options, isRead: true }),
      ).toEqual(ANN)
    }
  })

  it('counts what a key was refused, so it cannot be tried without end', async () => {
    const guarded = withKeys()
    for (let sent = 0; sent < RATE_LIMITS.upload.burst; sent += 1) {
      await expect(
        guardRequest(guarded, asked('reads', `10.0.1.${sent}`), {
          limit: 'upload',
        }),
      ).rejects.toMatchObject({ code: 'read_only_key' })
    }
    await expect(
      guardRequest(guarded, asked('reads', '10.0.2.1'), { limit: 'upload' }),
    ).rejects.toMatchObject({ code: 'rate_limited' })
  })
})
