import { Through } from '@/features/activity/activity'
import { bearerToken } from '@/features/api-keys/bearer-token'
import { KeyAccess } from '@/features/api-keys/api-key'

import type { Actor } from '../domain/actor.ts'
import type { Caller } from '../domain/caller.ts'
import type { KeyHolder, KeyReader } from '../domain/key-holder.ts'
import {
  ErrorKind,
  ForbiddenError,
  LimitError,
  UnauthorizedError,
  isAppError,
} from '../errors.ts'
import type { AuthGateway } from '../auth/auth-gateway.ts'
import type { RequestCounter } from '../metrics/request-metrics.ts'
import { limitMessage, setLimitHeaders } from '../limits/limit-headers.ts'
import type { Charge, RateLimiter } from '../limits/rate-limiter.ts'
import { WORK_COSTS } from '../limits/rate-limits.ts'
import type { RequestKind } from '@/features/api/request-kind'
import type { Logger } from './logger.ts'

const WRONG_KEY = 'That API key is not valid. It may have been cancelled.'
const READ_ONLY = 'That API key may only read. Use one with full access.'
const PERSON_ONLY =
  'An API key may not do this. Sign in on the website to do it.'

export type HttpRuntime = {
  auth: Pick<AuthGateway, 'getActor'>
  keys: KeyReader
  logger: Logger
  metrics: RequestCounter
  rateLimiter: RateLimiter
}

export type GuardedRequest = {
  headers: Headers
  address: string
  /** The headers of the answer to come, which say what is left of the limits. */
  answer: Headers
}

export type GuardOptions = {
  limit: RequestKind
  /** The work it causes, when that differs from what a request of its kind usually does. */
  cost?: number
  /** Whether it changes nothing, so a read only key may do it. */
  isRead?: boolean
  /** Whether only a signed-in person may do it, with no key at all. */
  isPersonOnly?: boolean
}

/** Who may do what a request asks, and what they asked it through. */
export type IdentifiedCaller = { actor: Actor; caller: Caller }

/** Who sent a request, and with which key, if with one. */
type Sender = { actor: Actor; key: Omit<KeyHolder, 'actor'> | null }

/**
 * Refuses the request when its subject has used up a limit. While the limits
 * cannot be read it is let through: a signed-in person can go on working, and
 * the caps on waiting jobs and storage are in the database. Signing in is
 * refused then (`guardAuthRequest`).
 */
export async function charge(
  { rateLimiter }: Pick<HttpRuntime, 'rateLimiter'>,
  subject: string,
  charges: ReadonlyArray<Charge>,
  answer: Headers,
): Promise<void> {
  try {
    const decision = await rateLimiter.take(subject, charges)
    setLimitHeaders(answer, decision)
    if (decision.allowed) return
    throw new LimitError(limitMessage(decision.retryAfterSeconds), {
      code: 'rate_limited',
    })
  } catch (error) {
    if (isAppError(error) && error.kind === ErrorKind.Unavailable) return
    throw error
  }
}

/** The first check of every request, before its body is read or anyone is looked up, so guessing is slowed. */
export function guardAddress(
  runtime: Pick<HttpRuntime, 'rateLimiter'>,
  { address, answer }: GuardedRequest,
  limit: RequestKind,
): Promise<void> {
  return charge(runtime, `address:${address}`, [{ kind: limit }], answer)
}

/** A request with a key is that key's, whatever cookie came with it. */
async function callerOf(
  { auth, keys }: HttpRuntime,
  headers: Headers,
): Promise<Sender> {
  const token = bearerToken(headers)
  if (token === null) {
    const actor = await auth.getActor(headers)
    if (actor === null) throw new UnauthorizedError()
    return { actor, key: null }
  }
  const holder = await keys.holderOf(token)
  if (holder === null) {
    throw new UnauthorizedError(WRONG_KEY, { code: 'invalid_api_key' })
  }
  const { actor, ...key } = holder
  return { actor, key }
}

async function identified(
  runtime: HttpRuntime,
  { headers, answer }: GuardedRequest,
): Promise<Sender> {
  try {
    return await callerOf(runtime, headers)
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      answer.set('WWW-Authenticate', 'Bearer')
    }
    throw error
  }
}

/**
 * Identifies the signed-in User, or the User whose API key was sent, takes the
 * request and the work it causes from their limits or the key's own, and
 * refuses what a key may not do.
 */
export async function guardUser(
  runtime: HttpRuntime,
  request: GuardedRequest,
  {
    limit,
    cost = WORK_COSTS[limit],
    isRead = false,
    isPersonOnly = false,
  }: GuardOptions,
): Promise<IdentifiedCaller> {
  const { actor, key } = await identified(runtime, request)
  const charges: Charge[] = [{ kind: limit }]
  if (cost > 0) charges.push({ kind: 'work', cost })
  const subject = key === null ? `user:${actor.userId}` : `key:${key.keyId}`
  await charge(runtime, subject, charges, request.answer)
  if (key === null) {
    return { actor, caller: { through: Through.Website, by: null } }
  }
  if (isPersonOnly) {
    throw new ForbiddenError(PERSON_ONLY, { code: 'person_only' })
  }
  if (!isRead && key.access !== KeyAccess.Full) {
    throw new ForbiddenError(READ_ONLY, { code: 'read_only_key' })
  }
  const by = { id: key.keyId, name: key.name }
  return { actor, caller: { through: Through.ApiKey, by } }
}
