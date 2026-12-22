import type { Actor } from '../domain/actor.ts'
import {
  ErrorKind,
  LimitError,
  UnauthorizedError,
  isAppError,
} from '../errors.ts'
import type { AuthGateway } from '../auth/auth-gateway.ts'
import { limitMessage, setLimitHeaders } from '../limits/limit-headers.ts'
import type { Charge, RateLimiter } from '../limits/rate-limiter.ts'
import { WORK_COSTS } from '../limits/rate-limits.ts'
import type { RequestKind } from '@/features/api/request-kind'
import type { Logger } from './logger.ts'

export type HttpRuntime = {
  auth: Pick<AuthGateway, 'getActor'>
  logger: Logger
  rateLimiter: RateLimiter
}

export type GuardedRequest = {
  headers: Headers
  address: string
  /** The headers of the answer to come, which say what is left of the limits. */
  answer: Headers
}

export type GuardOptions = {
  /** Whether a signed-in User is needed; if so the User is returned. */
  requireActor: boolean
  limit: RequestKind
  /** The work it causes, when that differs from what a request of its kind usually does. */
  cost?: number
}

/**
 * Refuses the request when its subject has used up a limit. While the limits
 * cannot be read it is let through: a signed-in person can go on working, and
 * the caps on waiting jobs and storage are in the database. Signing in is
 * refused then (`guardAuthRequest`).
 */
async function take(
  { rateLimiter }: HttpRuntime,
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
  runtime: HttpRuntime,
  { address, answer }: GuardedRequest,
  limit: RequestKind,
): Promise<void> {
  return take(runtime, `address:${address}`, [{ kind: limit }], answer)
}

/** Identifies the signed-in User and takes the request and the work it causes from their limits. */
export async function guardUser(
  runtime: HttpRuntime,
  { headers, answer }: GuardedRequest,
  { limit, cost = WORK_COSTS[limit] }: Omit<GuardOptions, 'requireActor'>,
): Promise<Actor> {
  const actor = await runtime.auth.getActor(headers)
  if (actor === null) throw new UnauthorizedError()
  const charges: Charge[] = [{ kind: limit }]
  if (cost > 0) charges.push({ kind: 'work', cost })
  await take(runtime, `user:${actor.userId}`, charges, answer)
  return actor
}

/** Both checks, for server functions and the routes outside `/api/v1`. */
export async function guardRequest(
  runtime: HttpRuntime,
  request: GuardedRequest,
  options: GuardOptions,
): Promise<Actor | null> {
  await guardAddress(runtime, request, options.limit)
  return options.requireActor ? guardUser(runtime, request, options) : null
}
