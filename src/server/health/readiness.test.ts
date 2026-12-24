// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MemoryLogger } from '../http/logger.ts'
import { HealthState, Readiness } from './readiness.ts'
import type { HealthChecks } from './readiness.ts'

const TIMING = { timeoutMs: 1000, keptMs: 2000 }

let logger: MemoryLogger
let checks: HealthChecks

function readiness(
  start: () => Promise<HealthChecks> = async () => checks,
): Readiness {
  return new Readiness({ start, logger, timing: TIMING })
}

beforeEach(() => {
  vi.useFakeTimers()
  logger = new MemoryLogger()
  checks = {
    database: vi.fn(async () => true),
    valkey: vi.fn(async () => true),
    workers: vi.fn(async () => true),
  }
})

afterEach(() => {
  vi.useRealTimers()
})

describe('whether the website can be used', () => {
  it('says each part can be used when it can', async () => {
    expect(await readiness().read()).toEqual({
      status: HealthState.Ok,
      checks: {
        website: HealthState.Ok,
        database: HealthState.Ok,
        valkey: HealthState.Ok,
        workers: HealthState.Ok,
      },
    })
  })

  it.each(['database', 'valkey', 'workers'] as const)(
    'says so when the %s cannot be used, and that the others can',
    async (name) => {
      checks[name] = async () => false
      const health = await readiness().read()
      expect(health.status).toBe(HealthState.Unavailable)
      expect(health.checks).toEqual({
        website: HealthState.Ok,
        database: HealthState.Ok,
        valkey: HealthState.Ok,
        workers: HealthState.Ok,
        [name]: HealthState.Unavailable,
      })
    },
  )

  it('counts a part that fails as one that cannot be used, and says why in the log only', async () => {
    checks.database = async () => {
      throw new Error('password authentication failed for user "lemonify"')
    }
    const health = await readiness().read()
    expect(health.checks.database).toBe(HealthState.Unavailable)
    expect(JSON.stringify(health)).not.toContain('password')
    expect(logger.lines).toEqual([
      {
        level: 'warn',
        message: 'A health check failed',
        fields: {
          check: 'database',
          detail: 'password authentication failed for user "lemonify"',
        },
      },
    ])
  })

  it('counts a part that does not answer in time as one that cannot be used', async () => {
    checks.valkey = () => new Promise(() => undefined)
    const reading = readiness().read()
    await vi.advanceTimersByTimeAsync(TIMING.timeoutMs)
    expect((await reading).checks.valkey).toBe(HealthState.Unavailable)
  })

  it('does not ask a part again while it still has not answered', async () => {
    const stuck = vi.fn(() => new Promise<boolean>(() => undefined))
    checks.database = stuck
    const ready = readiness()
    for (let asked = 0; asked < 3; asked += 1) {
      const reading = ready.read()
      await vi.advanceTimersByTimeAsync(TIMING.timeoutMs + TIMING.keptMs)
      await reading
    }
    expect(stuck).toHaveBeenCalledTimes(1)
  })

  it('says the website itself cannot be used while it cannot start', async () => {
    const health = await readiness(async () => {
      throw new Error('The bucket belongs to another database.')
    }).read()
    expect(health).toEqual({
      status: HealthState.Unavailable,
      checks: { website: HealthState.Unavailable },
    })
  })

  it('says so too while it is still starting', async () => {
    const reading = readiness(() => new Promise(() => undefined)).read()
    await vi.advanceTimersByTimeAsync(TIMING.timeoutMs)
    expect((await reading).checks).toEqual({
      website: HealthState.Unavailable,
    })
  })

  it('checks once for everyone who asks within a moment, and again after it', async () => {
    const ready = readiness()
    await Promise.all([ready.read(), ready.read()])
    await ready.read()
    expect(checks.database).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(TIMING.keptMs)
    await ready.read()
    expect(checks.database).toHaveBeenCalledTimes(2)
  })
})
