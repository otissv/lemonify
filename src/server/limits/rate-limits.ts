import type { RequestKind } from '@/features/api/request-kind'

export type RateLimit = {
  /** How many may come at once, after a rest. */
  burst: number
  /** How long until one more is allowed. */
  refillMs: number
}

const SECOND = 1000
const MINUTE = 60 * SECOND

/** How strictly each kind of request is limited: a burst, and then a steady rate. */
export const RATE_LIMITS = {
  default: { burst: 300, refillMs: SECOND / 5 },
  /** Requests that queue a render or an export. */
  queue: { burst: 120, refillMs: SECOND / 2 },
  /** Requests that queue AI jobs, or a workflow run that may hold them. */
  ai: { burst: 60, refillMs: SECOND },
  /** Pictures, their tiles and the LUTs they are drawn with: one screen can ask for a hundred, so they never count against what the person does. */
  picture: { burst: 3000, refillMs: SECOND / 50 },
  upload: { burst: 30, refillMs: 2 * SECOND },
  /** Opening the connection that tells a tab about changes. */
  realtime: { burst: 60, refillMs: SECOND },
  /** Every sign-in route, by address: slows password guessing without troubling a person who mistypes. */
  auth: { burst: 30, refillMs: 2 * SECOND },
  /** What agents' own servers ask while they sign in and renew it, by address: one app's servers ask for all the people who use it. */
  agentAuth: { burst: 300, refillMs: SECOND / 5 },
  /** The routes that send an email, by address. */
  authEmail: { burst: 5, refillMs: 3 * MINUTE },
  /** Email sent about one address, wherever the requests come from, so nobody's inbox can be flooded. */
  authTarget: { burst: 3, refillMs: 20 * MINUTE },
  /** The work one person's requests cause, in the units of `WORK_COSTS`. */
  work: { burst: 1200, refillMs: SECOND / 20 },
} as const satisfies Record<string, RateLimit>

export type RateLimitKind = keyof typeof RATE_LIMITS
export type RateLimitRules = Record<RateLimitKind, RateLimit>

/** What one request of each kind takes from its person's `work` limit; a rename is 1. */
export const WORK_COSTS: Record<RequestKind, number> = {
  picture: 0,
  default: 1,
  queue: 5,
  upload: 5,
  ai: 20,
}

/** Every limit, `multiplier` times looser. */
export function rateLimitRules(multiplier = 1): RateLimitRules {
  const rules: RateLimitRules = { ...RATE_LIMITS }
  for (const kind of Object.keys(RATE_LIMITS) as RateLimitKind[]) {
    const { burst, refillMs } = RATE_LIMITS[kind]
    rules[kind] = {
      burst: burst * multiplier,
      refillMs: refillMs / multiplier,
    }
  }
  return rules
}
