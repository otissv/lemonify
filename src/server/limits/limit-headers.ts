import {
  RATE_LIMIT_HEADER,
  RATE_LIMIT_POLICY_HEADER,
  RETRY_AFTER_HEADER,
} from '@/features/api/endpoint'

import type { RateDecision } from './rate-limiter.ts'

/** Says in an answer's headers what is left, and when to try again after a refusal, in the fields of the IETF rate limit draft. */
export function setLimitHeaders(
  headers: Headers,
  { allowed, retryAfterSeconds, standings }: RateDecision,
): void {
  const policies: string[] = []
  const left: string[] = []
  for (const standing of standings) {
    const { kind, limit, windowSeconds, remaining, resetSeconds } = standing
    policies.push(`"${kind}";q=${limit};w=${windowSeconds}`)
    left.push(`"${kind}";r=${remaining};t=${resetSeconds}`)
  }
  headers.set(RATE_LIMIT_POLICY_HEADER, policies.join(', '))
  headers.set(RATE_LIMIT_HEADER, left.join(', '))
  if (!allowed) headers.set(RETRY_AFTER_HEADER, String(retryAfterSeconds))
}

/** The same response with `headers` added to its own. */
export function withHeaders(response: Response, headers: Headers): Response {
  const added = new Response(response.body, response)
  for (const [name, value] of headers) added.headers.set(name, value)
  return added
}

export function limitMessage(seconds: number): string {
  return `Too many requests. Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`
}
