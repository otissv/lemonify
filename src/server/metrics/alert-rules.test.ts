// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { WorkerPool } from '@/features/ai/ai-tools'

import type { EndedJobs, QueuedJobs } from '../dao/job-statistics-dao.ts'
import { JobKind } from '../jobs/job-types.ts'
import { queueAlerts, requestAlerts } from './alert-rules.ts'
import type { RecentCount } from './recent-counts.ts'

const LIMITS = {
  errorPercent: 5,
  slowMs: 2000,
  slowPercent: 10,
  waitingMinutes: 10,
  failedJobPercent: 20,
}

function requests(overrides: Partial<RecentCount>): RecentCount {
  const name = 'GET /api/v1/documents'
  return { name, requests: 100, errors: 0, slow: 0, ...overrides }
}

function queued(overrides: Partial<QueuedJobs> = {}): QueuedJobs {
  return {
    pool: WorkerPool.Cpu,
    kind: JobKind.Preview,
    waiting: 3,
    running: 1,
    longestWaitSeconds: 601,
    ...overrides,
  }
}

function ended(overrides: Partial<EndedJobs> = {}): EndedJobs {
  return {
    kind: JobKind.Export,
    done: 7,
    failed: 3,
    cancelled: 0,
    medianSeconds: 1,
    slowestTwentiethSeconds: 1,
    ...overrides,
  }
}

describe('the alerts about requests', () => {
  it('are none while every endpoint is within its limits', () => {
    expect(requestAlerts([requests({ errors: 5, slow: 10 })], LIMITS)).toEqual(
      [],
    )
  })

  it('name the endpoint that goes wrong too often', () => {
    expect(requestAlerts([requests({ errors: 6 })], LIMITS)).toEqual([
      {
        key: 'errors GET /api/v1/documents',
        text: 'GET /api/v1/documents: 6 of 100 requests went wrong in 5 minutes (limit 5%).',
      },
    ])
  })

  it('name the endpoint that is slow too often', () => {
    expect(requestAlerts([requests({ slow: 11 })], LIMITS)).toEqual([
      {
        key: 'slow GET /api/v1/documents',
        text: 'GET /api/v1/documents: 11 of 100 answers took more than 2000 ms in 5 minutes (limit 10%).',
      },
    ])
  })

  it('wait for enough requests to say anything', () => {
    const few = requests({ requests: 19, errors: 19, slow: 19 })
    expect(requestAlerts([few], LIMITS)).toEqual([])
  })
})

describe('the alerts about jobs', () => {
  it('name the kind someone has waited on too long', () => {
    expect(queueAlerts([queued()], [], LIMITS)).toEqual([
      {
        key: 'waiting cpu preview',
        text: '3 preview jobs wait for a cpu worker, the first for 10 minutes (limit 10).',
      },
    ])
    expect(
      queueAlerts([queued({ longestWaitSeconds: 600 })], [], LIMITS),
    ).toEqual([])
  })

  it('leave work nobody watches to wait while its workers are busy', () => {
    const run = queued({ kind: JobKind.RunItem, running: 0 })
    const indexing = queued({ kind: JobKind.CaptionPictures, running: 0 })
    const busy = queued({ longestWaitSeconds: 0 })
    expect(queueAlerts([run, indexing, busy], [], LIMITS)).toEqual([])
  })

  it('name any work that waits while no job of its workers runs', () => {
    const stuck = queued({ kind: JobKind.RunItem, running: 0 })
    const elsewhere = queued({ pool: WorkerPool.Gpu, longestWaitSeconds: 0 })
    expect(
      queueAlerts([stuck, elsewhere], [], LIMITS).map(({ key }) => key),
    ).toEqual(['waiting cpu run-item'])
  })

  it('name the kind that fails too often, and count no cancelled job', () => {
    expect(queueAlerts([], [ended({ cancelled: 90 })], LIMITS)).toEqual([
      {
        key: 'failed export',
        text: '3 of 10 export jobs failed in 5 minutes (limit 20%).',
      },
    ])
    expect(queueAlerts([], [ended({ done: 12 })], LIMITS)).toEqual([])
    expect(queueAlerts([], [ended({ done: 0, failed: 4 })], LIMITS)).toEqual([])
  })
})
