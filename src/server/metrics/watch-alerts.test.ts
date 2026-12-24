// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { WorkerPool } from '@/features/ai/ai-tools'

import { MemoryAlertStateDao } from '../dao/memory/alert-state-dao.ts'
import { MemoryLogger } from '../http/logger.ts'
import { JobKind } from '../jobs/job-types.ts'
import { FixedClock } from '../testing/fakes.ts'
import { RequestMetrics } from './request-metrics.ts'
import { ALERT_CHECK_MS, watchAlerts } from './watch-alerts.ts'

const LIMITS = {
  errorPercent: 5,
  slowMs: 2000,
  slowPercent: 10,
  waitingMinutes: 10,
  failedJobPercent: 20,
  email: null,
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('watching for alerts', () => {
  it('looks at this server’s requests and at the shared queue each minute, until it is closed', async () => {
    const logger = new MemoryLogger()
    const requests = new RequestMetrics()
    const states = new MemoryAlertStateDao()
    const queued = vi.fn(async () => [
      {
        pool: WorkerPool.Cpu,
        kind: JobKind.Preview,
        waiting: 1,
        running: 0,
        longestWaitSeconds: 6000,
      },
    ])
    const watching = watchAlerts({
      requests,
      logger,
      states,
      server: 'one',
      limits: LIMITS,
      jobs: { queued, endedSince: async () => [] },
      email: null,
      clock: new FixedClock(),
    })
    for (let sent = 0; sent < 20; sent += 1) {
      requests.answered({ method: 'GET', route: '/a', status: 500, ms: 1 })
    }
    await vi.advanceTimersByTimeAsync(ALERT_CHECK_MS)
    expect(logger.lines.map(({ fields }) => fields.key).sort()).toEqual([
      'errors GET /a',
      'waiting cpu preview',
    ])
    expect(await states.list()).toHaveLength(1)
    await watching.stop()
    await vi.advanceTimersByTimeAsync(ALERT_CHECK_MS * 3)
    expect(queued).toHaveBeenCalledTimes(1)
  })

  it('still watches the requests while the queue cannot be read', async () => {
    const logger = new MemoryLogger()
    const requests = new RequestMetrics()
    const watching = watchAlerts({
      requests,
      logger,
      states: new MemoryAlertStateDao(),
      server: 'one',
      limits: LIMITS,
      jobs: {
        queued: async () => {
          throw new Error('The database is not up.')
        },
        endedSince: async () => [],
      },
      email: null,
      clock: new FixedClock(),
    })
    for (let sent = 0; sent < 20; sent += 1) {
      requests.answered({ method: 'GET', route: '/a', status: 503, ms: 1 })
    }
    await vi.advanceTimersByTimeAsync(ALERT_CHECK_MS)
    expect(logger.lines.map(({ message }) => message).sort()).toEqual([
      'Alert',
      'Checking the queue for alerts failed',
    ])
    await watching.stop()
  })
})
