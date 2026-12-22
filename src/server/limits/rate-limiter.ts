import type { RateLimit, RateLimitKind } from './rate-limits.ts'

const MS_PER_SECOND = 1000

export type Charge = {
  kind: RateLimitKind
  /** How much it takes; 1 when left out. */
  cost?: number
}

/** Where a subject is with one limit. */
export type Standing = {
  kind: RateLimitKind
  limit: number
  /** How long an empty limit takes to fill again. */
  windowSeconds: number
  remaining: number
  /** How long until the whole limit is there again. */
  resetSeconds: number
}

export type RateDecision = {
  allowed: boolean
  /** 0 when it is allowed. */
  retryAfterSeconds: number
  /** One for each charge, in their order. */
  standings: Standing[]
}

export interface RateLimiter {
  /**
   * Takes every charge from the subject's limits, or none when one of them has
   * too little left. Throws `UnavailableError` when the store cannot answer;
   * the caller decides what that means for the request.
   */
  take(subject: string, charges: ReadonlyArray<Charge>): Promise<RateDecision>
}

/** One limit after a decision, in milliseconds. */
export type Level = {
  remaining: number
  resetMs: number
  /** How long until its charge would fit; 0 when it did. */
  waitMs: number
}

function seconds(ms: number): number {
  return Math.ceil(ms / MS_PER_SECOND)
}

export function decisionOf(
  charges: ReadonlyArray<Charge>,
  rules: Record<RateLimitKind, RateLimit>,
  levels: ReadonlyArray<Level>,
): RateDecision {
  const standings: Standing[] = []
  let longestWaitMs = 0
  for (const [index, { kind }] of charges.entries()) {
    const level = levels[index]
    if (level === undefined) throw new Error(`The ${kind} limit has no answer.`)
    const { burst, refillMs } = rules[kind]
    longestWaitMs = Math.max(longestWaitMs, level.waitMs)
    standings.push({
      kind,
      limit: burst,
      windowSeconds: seconds(burst * refillMs),
      remaining: level.remaining,
      resetSeconds: seconds(level.resetMs),
    })
  }
  return {
    allowed: longestWaitMs === 0,
    retryAfterSeconds: seconds(longestWaitMs),
    standings,
  }
}
