// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { WebhookEvent } from '@/features/webhooks/webhook'
import { RunState } from '@/features/workflows/workflow-run'

import { JobKind, JobState } from '../jobs/job-types.ts'
import type { JobRecord } from '../jobs/job-types.ts'
import { createTestDatabase, insertTestUser } from '../testing/test-database.ts'
import type { TestDatabase } from '../testing/test-database.ts'
import { job } from './contract/job-dao.contract.ts'
import { webhook } from './contract/webhook-dao.contract.ts'
import { run, workflow } from './contract/workflow-dao.contract.ts'
import { PostgresJobDao } from './postgres/job-dao.ts'
import { PostgresWebhookDao } from './postgres/webhook-dao.ts'
import { PostgresWorkflowDao } from './postgres/workflow-dao.ts'

const T1 = '2026-01-01T00:00:01.000Z'
const T2 = '2026-01-01T00:00:02.000Z'

let test: TestDatabase
let jobs: PostgresJobDao
let webhooks: PostgresWebhookDao
let workflows: PostgresWorkflowDao

beforeEach(async () => {
  test = await createTestDatabase()
  jobs = new PostgresJobDao(test.database)
  webhooks = new PostgresWebhookDao(test.database)
  workflows = new PostgresWorkflowDao(test.database)
  await insertTestUser(test.database, 'ann')
  await insertTestUser(test.database, 'bob')
  await webhooks.insert(webhook('all'), 10)
  await webhooks.insert(
    webhook('runs', { events: [WebhookEvent.RunFinished] }),
    10,
  )
  await webhooks.insert(webhook('off', { turnedOffAt: T1 }), 10)
  await webhooks.insert(webhook('bobs', { ownerId: 'bob' }), 10)
})

afterEach(() => test.close())

function exportJob(id: string, overrides: Partial<JobRecord> = {}): JobRecord {
  return job({ id, kind: JobKind.Export, documentId: null, ...overrides })
}

async function told(webhookId: string) {
  const page = { limit: 10, descending: false }
  const deliveries = await webhooks.listDeliveries(webhookId, page)
  return deliveries.map(({ type, subjectId, body }) => ({
    type,
    subjectId,
    data: JSON.parse(body).data,
  }))
}

const isTold = (id: string, state: string) => ({
  type: 'job.finished',
  subjectId: id,
  data: expect.objectContaining({ id, state }),
})

describe('a job that ends', () => {
  it('has the webhooks of its owner told that asked for it and are on', async () => {
    await jobs.enqueue([exportJob('job-1')])
    await jobs.claim('job-1', 'worker', T1)
    const failed = { state: JobState.Failed, error: 'It broke.' } as const
    expect(await jobs.finish('job-1', failed, [], T2)).toBe(true)
    expect(await told('all')).toEqual([isTold('job-1', 'failed')])
    for (const other of ['runs', 'off', 'bobs']) {
      expect(await told(other)).toEqual([])
    }
  })

  it('is told once, however often it is ended', async () => {
    await jobs.enqueue([exportJob('job-1')])
    await jobs.claim('job-1', 'worker', T1)
    const cancelled = { state: JobState.Cancelled } as const
    await Promise.all([
      jobs.finish('job-1', cancelled, [], T2),
      jobs.finish('job-1', cancelled, [], T2),
    ])
    expect(await told('all')).toHaveLength(1)
  })

  it('is told when it was still waiting and is cancelled, but not when it is only asked to stop', async () => {
    await jobs.enqueue([exportJob('waiting'), exportJob('running')])
    await jobs.claim('running', 'worker', T1)
    await jobs.requestCancel('waiting', T2)
    await jobs.requestCancel('running', T2)
    expect(await told('all')).toEqual([isTold('waiting', 'cancelled')])
  })

  it('is not told when it is the app’s own', async () => {
    await jobs.enqueue([job({ documentId: null })])
    await jobs.requestCancel('job-1', T2)
    expect(await told('all')).toEqual([])
  })

  it('is told only if it ends: neither is kept when the next jobs cannot be', async () => {
    await jobs.enqueue([exportJob('job-1')])
    await jobs.claim('job-1', 'worker', T1)
    const done = {
      state: JobState.Done,
      result: { kind: JobKind.Export, resultId: 'r1' },
    } as const
    await expect(
      jobs.finish('job-1', done, [exportJob('job-1')], T2),
    ).rejects.toThrow()
    expect((await jobs.findById('job-1'))?.state).toBe(JobState.Running)
    expect(await told('all')).toEqual([])
  })
})

describe('a run that ends', () => {
  it('is told once to each webhook that asked, by the one that ended it', async () => {
    await workflows.insert(workflow())
    await workflows.insertRun(run())
    const ended = await Promise.all([
      workflows.endRun('run-1', RunState.Done, T1),
      workflows.endRun('run-1', RunState.Done, T2),
    ])
    expect(ended.filter(Boolean)).toHaveLength(1)
    for (const id of ['all', 'runs']) {
      expect(await told(id)).toEqual([
        {
          type: 'run.finished',
          subjectId: 'run-1',
          data: { id: 'run-1', number: 1, workflowId: 'wf-1', state: 'done' },
        },
      ])
    }
    expect(await told('off')).toEqual([])
  })

  it('counts as left unended only while none of its jobs is active', async () => {
    await workflows.insert(workflow())
    await workflows.insertRun(run())
    await jobs.enqueue([exportJob('step', { workflowRunId: 'run-1' })])
    expect(await workflows.listEndedRuns(T1)).toEqual([])
    await jobs.requestCancel('step', T1)
    const left = await workflows.listEndedRuns(T1)
    expect(left.map(({ id }) => id)).toEqual(['run-1'])
  })
})
