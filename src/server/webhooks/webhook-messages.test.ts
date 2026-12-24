// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { webhookMessageSchema } from '@/features/webhooks/webhook'
import { RunState } from '@/features/workflows/workflow-run'

import { job } from '../dao/contract/job-dao.contract.ts'
import { JobKind, JobState } from '../jobs/job-types.ts'
import { newsOfJob, newsOfRun, testMessage } from './webhook-messages.ts'

const AT = '2026-01-01T00:00:00.000Z'

const exported = job({
  kind: JobKind.Export,
  state: JobState.Done,
  result: { kind: JobKind.Export, resultId: 'result-1' },
  finishedAt: AT,
})

function messageIn(body: string | undefined): unknown {
  return webhookMessageSchema.parse(JSON.parse(body ?? ''))
}

describe('what an app is told of a job', () => {
  it('is how it ended and what it made, which the app then reads itself', () => {
    const news = newsOfJob(exported)
    expect(news).toMatchObject({
      ownerId: 'ann',
      type: 'job.finished',
      subjectId: 'job-1',
      at: AT,
    })
    expect(messageIn(news?.body)).toEqual({
      type: 'job.finished',
      timestamp: AT,
      data: {
        id: 'job-1',
        kind: 'export',
        state: 'done',
        error: null,
        documentId: 'doc-1',
        resultId: 'result-1',
      },
    })
  })

  it('is why it failed', () => {
    const failed = job({
      kind: JobKind.AiLayer,
      state: JobState.Failed,
      error: 'The model could not be loaded.',
      finishedAt: AT,
    })
    expect(messageIn(newsOfJob(failed)?.body)).toMatchObject({
      data: {
        state: 'failed',
        error: 'The model could not be loaded.',
        resultId: null,
      },
    })
  })

  it.each([
    JobKind.Preview,
    JobKind.Thumbnail,
    JobKind.SearchPictures,
    JobKind.RunItem,
  ])('is nothing for one of the app’s own, or of a run: %s', (kind) => {
    expect(newsOfJob({ ...exported, kind })).toBeNull()
  })

  it('is nothing while it has not ended', () => {
    const waiting = { ...exported, state: JobState.Waiting, finishedAt: null }
    expect(newsOfJob(waiting)).toBeNull()
  })
})

describe('what an app is told of a run', () => {
  const run = {
    id: 'run-1',
    number: 3,
    workflowId: null,
    ownerId: 'ann',
    finishedAt: AT,
  }

  it('is which it was and how it ended', () => {
    const news = newsOfRun({ ...run, state: RunState.Failed })
    expect(news).toMatchObject({ type: 'run.finished', subjectId: 'run-1' })
    expect(messageIn(news?.body)).toEqual({
      type: 'run.finished',
      timestamp: AT,
      data: { id: 'run-1', number: 3, workflowId: null, state: 'failed' },
    })
  })

  it('is nothing while it goes on', () => {
    expect(
      newsOfRun({ ...run, state: RunState.Running, finishedAt: null }),
    ).toBeNull()
  })
})

describe('a message to try a webhook with', () => {
  it('names the webhook', () => {
    expect(messageIn(testMessage('hook-1', AT))).toEqual({
      type: 'webhook.test',
      timestamp: AT,
      data: { webhookId: 'hook-1' },
    })
  })
})
