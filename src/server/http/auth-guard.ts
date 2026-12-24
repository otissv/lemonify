import { createHash } from 'node:crypto'

import { RETRY_AFTER_HEADER } from '@/features/api/endpoint'

import { ErrorKind, isAppError } from '../errors.ts'
import { limitMessage, setLimitHeaders } from '../limits/limit-headers.ts'
import type { RateLimiter } from '../limits/rate-limiter.ts'
import type { RateLimitKind } from '../limits/rate-limits.ts'

/** The sign-in routes that make the server send an email. */
const EMAIL_ROUTES: ReadonlySet<string> = new Set([
  '/api/auth/sign-up/email',
  '/api/auth/request-password-reset',
  '/api/auth/send-verification-email',
])

/** What an agent's servers ask, with no password or cookie to guess. */
const AGENT_ROUTES: ReadonlySet<string> = new Set([
  '/api/auth/jwks',
  '/api/auth/oauth2/token',
  '/api/auth/oauth2/revoke',
])
const DISCOVERY_PREFIX = '/.well-known/'

/** Bodies of these routes are a few fields; anything bigger is not worth reading for an address. */
const MAX_READABLE_BODY_BYTES = 4096

const SIGN_OUT_ROUTE = '/api/auth/sign-out'
const RETRY_WHEN_UNAVAILABLE_SECONDS = 5

function refusal(
  status: number,
  code: string,
  message: string,
  answer: Headers,
): Response {
  const headers = new Headers(answer)
  headers.set('content-type', 'application/json')
  return new Response(JSON.stringify({ code, message }), { status, headers })
}

/** Whether a request can be answered while nothing counts it: it reads who is signed in, or signs them out. */
function isSafeUncounted({ method, url }: Request): boolean {
  return method === 'GET' || new URL(url).pathname === SIGN_OUT_ROUTE
}

/** An address is personal, so the store is given only its hash. */
function hashOf(email: string): string {
  return createHash('sha256').update(email).digest('hex')
}

function isFromAgent(pathname: string): boolean {
  return AGENT_ROUTES.has(pathname) || pathname.startsWith(DISCOVERY_PREFIX)
}

async function targetOf(request: Request): Promise<string | undefined> {
  const length = Number(request.headers.get('content-length') ?? 0)
  if (length > MAX_READABLE_BODY_BYTES) return undefined
  try {
    const body: unknown = await request.clone().json()
    if (typeof body !== 'object' || body === null || !('email' in body)) {
      return undefined
    }
    const { email } = body
    return typeof email === 'string' ? email.trim().toLowerCase() : undefined
  } catch {
    return undefined
  }
}

/**
 * The limits in front of Better Auth's routes. Better Auth's own limiter is
 * turned off (it is off outside production anyway, and cannot see a visitor's
 * address, so it would put everyone in one bucket); these are the only ones.
 * Returns the refusal to send, or null to carry on. The routes that send email
 * are held to a far lower rate, both per address and per recipient, because each one costs money and can fill a stranger's inbox.
 * While the limits cannot be read, signing in and sending email are refused,
 * since nothing would slow a person guessing passwords.
 */
export async function guardAuthRequest(
  limiter: RateLimiter,
  request: Request,
  address: string,
  answer: Headers,
): Promise<Response | null> {
  const { pathname } = new URL(request.url)
  const checks: Array<[RateLimitKind, string]> = [
    [isFromAgent(pathname) ? 'agentAuth' : 'auth', `address:${address}`],
  ]
  if (EMAIL_ROUTES.has(pathname)) {
    checks.push(['authEmail', `address:${address}`])
    const target = await targetOf(request)
    if (target !== undefined) {
      checks.push(['authTarget', `email:${hashOf(target)}`])
    }
  }
  try {
    for (const [kind, subject] of checks) {
      const decision = await limiter.take(subject, [{ kind }])
      setLimitHeaders(answer, decision)
      if (!decision.allowed) {
        const message = limitMessage(decision.retryAfterSeconds)
        return refusal(429, 'RATE_LIMITED', message, answer)
      }
    }
  } catch (error) {
    if (!isAppError(error) || error.kind !== ErrorKind.Unavailable) throw error
    if (isSafeUncounted(request)) return null
    answer.set(RETRY_AFTER_HEADER, String(RETRY_WHEN_UNAVAILABLE_SECONDS))
    return refusal(503, 'UNAVAILABLE', error.message, answer)
  }
  return null
}
