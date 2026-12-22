import { decisionOf } from './rate-limiter.ts'
import type {
  Charge,
  Level,
  RateDecision,
  RateLimiter,
} from './rate-limiter.ts'
import { rateLimitRules } from './rate-limits.ts'
import type { RateLimitRules } from './rate-limits.ts'

/** Stands in for the Valkey one in tests. `fullAt` holds when each limit is whole again. */
export class MemoryRateLimiter implements RateLimiter {
  readonly #fullAt: Map<string, number>
  readonly #now: () => number
  readonly #rules: RateLimitRules

  constructor(
    now: () => number = Date.now,
    rules: Partial<RateLimitRules> = {},
    fullAt: Map<string, number> = new Map(),
  ) {
    this.#now = now
    this.#rules = { ...rateLimitRules(), ...rules }
    this.#fullAt = fullAt
  }

  async take(
    subject: string,
    charges: ReadonlyArray<Charge>,
  ): Promise<RateDecision> {
    const now = this.#now()
    const taken = charges.map(({ kind, cost = 1 }) => {
      const { burst, refillMs } = this.#rules[kind]
      const key = `${subject}:${kind}`
      const before = Math.max(this.#fullAt.get(key) ?? now, now)
      const after = before + Math.min(cost, burst) * refillMs
      const waitMs = Math.max(0, after - now - burst * refillMs)
      return { key, burst, refillMs, before, after, waitMs }
    })
    const allowed = taken.every(({ waitMs }) => waitMs === 0)
    const levels: Level[] = []
    for (const { key, burst, refillMs, before, after, waitMs } of taken) {
      const fullAt = allowed ? after : before
      if (allowed) this.#fullAt.set(key, after)
      levels.push({
        remaining: Math.floor(burst - (fullAt - now) / refillMs),
        resetMs: fullAt - now,
        waitMs,
      })
    }
    return decisionOf(charges, this.#rules, levels)
  }
}
