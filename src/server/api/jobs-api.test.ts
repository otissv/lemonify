// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { apiContract } from '@/features/api/contract'
import { WorkerPool } from '@/features/ai/ai-tools'
import type { JobView } from '@/features/jobs/job-view'
import type { Page } from '@/features/lists/list-query'

import type { Actor } from '../domain/actor.ts'
import { JobKind, JobState } from '../jobs/job-types.ts'
import { ApiHarness } from '../testing/api-harness.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const BOB: Actor = { userId: 'bob', name: 'Bob' }
const NOBODY = '00000000-0000-4000-8000-000000000000'

const answered = new Set<string>()
let harness: ApiHarness

beforeEach(async () => {
  harness = await ApiHarness.start(answered)
})

afterAll(() => {
  expect(harness.api.untried(apiContract.jobs)).toEqual([])
})

async function queue(documentId: string, actor = ANN): Promise<string> {
  const [job] = await harness.jobs.enqueue(actor, [
    {
      kind: JobKind.Preview,
      payload: { kind: JobKind.Preview, documentId, revision: 0 },
      pool: WorkerPool.Cpu,
      groupKey: documentId,
      documentId,
    },
  ])
  if (job === undefined) throw new Error('No job was queued.')
  return job.id
}

async function listed(query = ''): Promise<Page<JobView>> {
  const response = await harness.send('GET', `/jobs${query}`)
  expect(response.status).toBe(200)
  return response.json()
}

async function refusal(
  method: string,
  address: string,
): Promise<{ status: number; code: string }> {
  const response = await harness.send(method, address)
  const { code } = await response.json()
  return { status: response.status, code }
}

describe('the list of jobs', () => {
  it('gives a page of the person’s own, and the page after it', async () => {
    const mine = [await queue('d1'), await queue('d2'), await queue('d3')]
    await queue('d4', BOB)

    const first = await listed('?limit=2')
    expect(first.items).toHaveLength(2)
    expect(first.previous).toBeNull()
    const second = await listed(`?limit=2&after=${first.next}`)
    expect(second.next).toBeNull()
    const ids = [...first.items, ...second.items].map(({ id }) => id)
    expect(new Set(ids)).toEqual(new Set(mine))
    expect(ids).toHaveLength(mine.length)
  })

  it('keeps only the jobs of a state, a kind and a document', async () => {
    const waiting = await queue('d1')
    const cancelled = await queue('d1')
    await queue('d2')
    await harness.jobs.cancel(ANN, cancelled)

    const { items } = await listed(
      `?state=waiting&kind=${JobKind.Preview}&documentId=d1`,
    )
    expect(items.map(({ id }) => id)).toEqual([waiting])
    expect((await listed('?runId=r1')).items).toEqual([])
  })

  it('says nothing of how the queue runs them', async () => {
    await queue('d1')
    const [job] = (await listed()).items
    expect(Object.keys(job ?? {}).sort()).toEqual([
      'createdAt',
      'documentId',
      'error',
      'finishedAt',
      'id',
      'kind',
      'progress',
      'ranOnCpu',
      'result',
      'startedAt',
      'state',
      'workflowRunId',
    ])
  })

  it('refuses a state there is not, and a cursor it never gave', async () => {
    expect(await refusal('GET', '/jobs?state=asleep')).toEqual({
      status: 422,
      code: 'invalid_input',
    })
    expect(await refusal('GET', '/jobs?after=nonsense')).toMatchObject({
      code: 'invalid_cursor',
    })
  })
})

describe('one job', () => {
  it('is read and cancelled', async () => {
    const id = await queue('d1')
    const read = await harness.send('GET', `/jobs/${id}`)
    expect(await read.json()).toMatchObject({ id, state: JobState.Waiting })

    const cancelled = await harness.send('POST', `/jobs/${id}/cancel`)
    expect(cancelled.status).toBe(200)
    expect(await cancelled.json()).toMatchObject({
      id,
      state: JobState.Cancelled,
    })
  })

  it('looks the same when it is someone else’s as when there is none', async () => {
    const theirs = await queue('d1', BOB)
    const missing = { status: 404, code: 'not_found' }
    for (const id of [theirs, NOBODY]) {
      expect(await refusal('GET', `/jobs/${id}`)).toEqual(missing)
      expect(await refusal('POST', `/jobs/${id}/cancel`)).toEqual(missing)
    }
    expect((await harness.jobs.get(BOB, theirs)).state).toBe(JobState.Waiting)
  })
})
