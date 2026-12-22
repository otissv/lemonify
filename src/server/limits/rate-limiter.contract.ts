import { beforeEach, describe, expect, it } from 'vitest'

import type { RateLimiter } from './rate-limiter.ts'
import type { RateLimitRules } from './rate-limits.ts'

/** Small enough that a test on a real clock is over quickly. */
export const CONTRACT_RULES: Partial<RateLimitRules> = {
  default: { burst: 3, refillMs: 200 },
  queue: { burst: 2, refillMs: 60_000 },
  work: { burst: 10, refillMs: 60_000 },
}

export type LimiterUnderTest = {
  limiter: RateLimiter
  /** A second one on the same store, as another web server has. */
  another: RateLimiter
  wait(ms: number): Promise<void>
}

/** What every rate limiter does, wherever it keeps its counts. */
export function describeRateLimiter(
  name: string,
  make: () => Promise<LimiterUnderTest>,
): void {
  describe(name, () => {
    let limiter: RateLimiter
    let another: RateLimiter
    let wait: LimiterUnderTest['wait']

    beforeEach(async () => {
      const made = await make()
      limiter = made.limiter
      another = made.another
      wait = made.wait
    })

    async function allowed(subject: string, count: number): Promise<boolean[]> {
      const answers: boolean[] = []
      for (let taken = 0; taken < count; taken += 1) {
        const decision = await limiter.take(subject, [{ kind: 'queue' }])
        answers.push(decision.allowed)
      }
      return answers
    }

    it('allows a burst, then refuses and says how long to wait', async () => {
      expect(await allowed('ann', 3)).toEqual([true, true, false])
      const refused = await limiter.take('ann', [{ kind: 'queue' }])
      expect(refused.retryAfterSeconds).toBeGreaterThan(55)
      expect(refused.retryAfterSeconds).toBeLessThanOrEqual(60)
    })

    it('gives one back at a time, not all at once when a window ends', async () => {
      for (let taken = 0; taken < 3; taken += 1) {
        await limiter.take('ann', [{ kind: 'default' }])
      }
      expect((await limiter.take('ann', [{ kind: 'default' }])).allowed).toBe(
        false,
      )
      await wait(220)
      expect((await limiter.take('ann', [{ kind: 'default' }])).allowed).toBe(
        true,
      )
      expect((await limiter.take('ann', [{ kind: 'default' }])).allowed).toBe(
        false,
      )
    })

    it('says what is left', async () => {
      const { standings } = await limiter.take('ann', [{ kind: 'queue' }])
      expect(standings).toEqual([
        {
          kind: 'queue',
          limit: 2,
          windowSeconds: 120,
          remaining: 1,
          resetSeconds: 60,
        },
      ])
    })

    it('counts each subject and each kind on its own', async () => {
      await allowed('ann', 2)
      expect(await allowed('bob', 1)).toEqual([true])
      expect((await limiter.take('ann', [{ kind: 'default' }])).allowed).toBe(
        true,
      )
    })

    it('takes a dear request’s whole cost', async () => {
      const { standings } = await limiter.take('ann', [
        { kind: 'work', cost: 8 },
      ])
      expect(standings[0]?.remaining).toBe(2)
      const refused = await limiter.take('ann', [{ kind: 'work', cost: 3 }])
      expect(refused.allowed).toBe(false)
      const cheap = await limiter.take('ann', [{ kind: 'work', cost: 2 }])
      expect(cheap.allowed).toBe(true)
    })

    it('allows a request that costs more than the whole burst once nothing else is used', async () => {
      const first = await limiter.take('ann', [{ kind: 'work', cost: 50 }])
      const second = await limiter.take('ann', [{ kind: 'work', cost: 50 }])
      expect([first.allowed, second.allowed]).toEqual([true, false])
    })

    it('takes nothing from any limit when one of them refuses', async () => {
      await limiter.take('ann', [{ kind: 'work', cost: 10 }])
      const refused = await limiter.take('ann', [
        { kind: 'queue' },
        { kind: 'work', cost: 1 },
      ])
      expect(refused.allowed).toBe(false)
      expect(refused.standings.map(({ remaining }) => remaining)).toEqual([
        2, 0,
      ])
      expect(await allowed('ann', 2)).toEqual([true, true])
    })

    it('shares its counts with every server on the same store', async () => {
      await allowed('ann', 2)
      const elsewhere = await another.take('ann', [{ kind: 'queue' }])
      expect(elsewhere.allowed).toBe(false)
    })

    it('never allows more than the burst to requests that arrive together', async () => {
      const decisions = await Promise.all(
        Array.from({ length: 12 }, (_, index) =>
          (index % 2 === 0 ? limiter : another).take('ann', [
            { kind: 'queue' },
          ]),
        ),
      )
      expect(decisions.filter((decision) => decision.allowed)).toHaveLength(2)
    })
  })
}
