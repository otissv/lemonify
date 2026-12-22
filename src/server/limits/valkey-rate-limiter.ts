import { z } from 'zod'

import type { Valkey } from '../valkey/valkey.ts'
import { decisionOf } from './rate-limiter.ts'
import type {
  Charge,
  Level,
  RateDecision,
  RateLimiter,
} from './rate-limiter.ts'
import type { RateLimitRules } from './rate-limits.ts'

/**
 * Each key holds when its limit is whole again, in milliseconds. A charge moves
 * that later by what it costs, and fits while it stays within one burst of now.
 * The clock is the store's, so servers whose clocks differ still agree. It runs
 * as one script, so requests on several servers cannot take the same allowance.
 * ARGV holds the burst, the refill time and the cost of each key. Differences
 * below a microsecond are rounding, not a wait.
 */
export const TAKE_SCRIPT = `
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + tonumber(time[2]) / 1000
local before, after, wait = {}, {}, {}
local allowed = true
for i = 1, #KEYS do
  local burst = tonumber(ARGV[i * 3 - 2])
  local refill = tonumber(ARGV[i * 3 - 1])
  local cost = math.min(tonumber(ARGV[i * 3]), burst)
  before[i] = math.max(tonumber(redis.call('GET', KEYS[i]) or now), now)
  after[i] = before[i] + cost * refill
  wait[i] = after[i] - now - burst * refill
  if wait[i] < 0.001 then wait[i] = 0 else allowed = false end
end
local levels = {}
for i = 1, #KEYS do
  local burst = tonumber(ARGV[i * 3 - 2])
  local refill = tonumber(ARGV[i * 3 - 1])
  local full = before[i]
  if allowed then
    full = after[i]
    if full > now then
      redis.call('SET', KEYS[i], string.format('%.3f', full), 'PX', math.ceil(full - now))
    end
  end
  levels[#levels + 1] = math.floor(burst - (full - now) / refill + 0.001)
  levels[#levels + 1] = math.ceil(full - now - 0.001)
  levels[#levels + 1] = math.ceil(wait[i])
end
return levels
`

const NUMBERS_PER_LIMIT = 3
const answerSchema = z.array(z.number().int())

/** Keeps every limit in Valkey, so all the web servers share them and a restart does not clear them. */
export class ValkeyRateLimiter implements RateLimiter {
  readonly #valkey: Pick<Valkey, 'run' | 'key'>
  readonly #rules: RateLimitRules

  constructor(valkey: Pick<Valkey, 'run' | 'key'>, rules: RateLimitRules) {
    this.#valkey = valkey
    this.#rules = rules
  }

  async take(
    subject: string,
    charges: ReadonlyArray<Charge>,
  ): Promise<RateDecision> {
    const keys: string[] = []
    const values: number[] = []
    for (const { kind, cost = 1 } of charges) {
      const { burst, refillMs } = this.#rules[kind]
      // The braces keep one subject's limits together on a store split over several machines.
      keys.push(this.#valkey.key(`limit:{${subject}}:${kind}`))
      values.push(burst, refillMs, cost)
    }
    const numbers = answerSchema.parse(
      await this.#valkey.run(TAKE_SCRIPT, keys, values),
    )
    const levels: Level[] = []
    for (let at = 0; at < numbers.length; at += NUMBERS_PER_LIMIT) {
      const [remaining = 0, resetMs = 0, waitMs = 0] = numbers.slice(at)
      levels.push({ remaining: Math.max(0, remaining), resetMs, waitMs })
    }
    return decisionOf(charges, this.#rules, levels)
  }
}
