// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { WorkerPool } from '@/features/ai/ai-tools'

import { JobKind, JobState } from '../jobs/job-types.ts'
import type { JobRecord } from '../jobs/job-types.ts'
import { createTestDatabase, insertTestUser } from '../testing/test-database.ts'
import type { TestDatabase } from '../testing/test-database.ts'
import { job } from './contract/job-dao.contract.ts'
import { PostgresJobDao } from './postgres/job-dao.ts'
import { PostgresJobStatisticsDao } from './postgres/job-statistics-dao.ts'

const NOW = '2026-01-01T01:00:00.000Z'
const LONG_AGO = '2026-01-01T00:00:00.000Z'

let test: TestDatabase
let statistics: PostgresJobStatisticsDao
let made: number

function at(seconds: number): string {
  return new Date(Date.parse(LONG_AGO) + seconds * 1000).toISOString()
}

async function add(...jobs: Array<Partial<JobRecord>>): Promise<void> {
  await new PostgresJobDao(test.database).enqueue(
    jobs.map((overrides) => {
      made += 1
      return job({ id: `job-${made}`, documentId: null, ...overrides })
    }),
  )
}

beforeEach(async () => {
  made = 0
  test = await createTestDatabase()
  await insertTestUser(test.database, 'ann')
  await insertTestUser(test.database, 'bob')
  statistics = new PostgresJobStatisticsDao(test.database)
})

afterEach(() => test.close())

describe('PostgresJobStatisticsDao', () => {
  it('counts what waits and runs, of everyone, with the longest wait', async () => {
    await add(
      { createdAt: at(3540) },
      { createdAt: at(3000), ownerId: 'bob' },
      { state: JobState.Running, startedAt: at(10), createdAt: at(1) },
      { kind: JobKind.AiStep, pool: WorkerPool.Gpu, state: JobState.Running },
      { state: JobState.Done, finishedAt: at(5) },
    )
    const queued = await statistics.queued(NOW)
    expect(queued).toHaveLength(2)
    expect(queued).toContainEqual({
      pool: WorkerPool.Cpu,
      kind: JobKind.Preview,
      waiting: 2,
      running: 1,
      longestWaitSeconds: 600,
    })
    expect(queued).toContainEqual({
      pool: WorkerPool.Gpu,
      kind: JobKind.AiStep,
      waiting: 0,
      running: 1,
      longestWaitSeconds: 0,
    })
  })

  it('counts how jobs ended lately, and how long they ran', async () => {
    const done = { state: JobState.Done, startedAt: at(100) }
    await add(
      { ...done, finishedAt: at(101) },
      { ...done, finishedAt: at(102) },
      { ...done, state: JobState.Failed, finishedAt: at(103) },
      { state: JobState.Cancelled, finishedAt: at(104) },
      { ...done, startedAt: at(1), finishedAt: at(50) },
    )
    const [ended, ...others] = await statistics.endedSince(at(60))
    expect(others).toEqual([])
    expect(ended).toMatchObject({
      kind: JobKind.Preview,
      done: 2,
      failed: 1,
      cancelled: 1,
      medianSeconds: 2,
    })
    expect(ended?.slowestTwentiethSeconds).toBeCloseTo(2.9)
  })

  it('has no time for jobs that never started', async () => {
    await add({ state: JobState.Cancelled, finishedAt: at(104) })
    expect(await statistics.endedSince(at(60))).toEqual([
      {
        kind: JobKind.Preview,
        done: 0,
        failed: 0,
        cancelled: 1,
        medianSeconds: null,
        slowestTwentiethSeconds: null,
      },
    ])
  })
})
