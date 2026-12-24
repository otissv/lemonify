import {
  TEST_EVENT,
  TOLD_JOB_KINDS,
  WebhookEvent,
} from '@/features/webhooks/webhook'
import type {
  FinishedJobMessage,
  FinishedRunMessage,
  WebhookMessage,
} from '@/features/webhooks/webhook'
import { RunState } from '@/features/workflows/workflow-run'

import type { WebhookNews } from '../dao/webhook-dao.ts'
import type { WorkflowRunRecord } from '../dao/workflow-dao.ts'
import { JobState } from '../jobs/job-types.ts'
import type { JobKind, JobRecord } from '../jobs/job-types.ts'

type ToldKind = (typeof TOLD_JOB_KINDS)[number]

type EndedRun = Pick<
  WorkflowRunRecord,
  'id' | 'number' | 'workflowId' | 'ownerId' | 'state' | 'finishedAt'
>

/** Whether anyone can ask to be told when a job of this kind ends. */
export function isTold(kind: JobKind): kind is ToldKind {
  return TOLD_JOB_KINDS.some((told) => told === kind)
}

function textOf(message: WebhookMessage): string {
  return JSON.stringify(message)
}

function resultOf({ result }: JobRecord): string | null {
  return result !== null && 'resultId' in result ? result.resultId : null
}

/** What is told when a job has ended; null for one nobody can ask about, or that has not. */
export function newsOfJob(job: JobRecord): WebhookNews | null {
  const { id, kind, ownerId, state, error, documentId, finishedAt } = job
  if (!isTold(kind) || finishedAt === null) return null
  if (state === JobState.Waiting || state === JobState.Running) return null
  const data: FinishedJobMessage['data'] = {
    id,
    kind,
    state,
    error,
    documentId,
    resultId: resultOf(job),
  }
  const type = WebhookEvent.JobFinished
  const body = textOf({ type, timestamp: finishedAt, data })
  return { ownerId, type, subjectId: id, body, at: finishedAt }
}

/** What is told when a run has ended; null while it has not. */
export function newsOfRun(run: EndedRun): WebhookNews | null {
  const { id, number, workflowId, ownerId, state, finishedAt } = run
  if (state === RunState.Running || finishedAt === null) return null
  const data: FinishedRunMessage['data'] = { id, number, workflowId, state }
  const type = WebhookEvent.RunFinished
  const body = textOf({ type, timestamp: finishedAt, data })
  return { ownerId, type, subjectId: id, body, at: finishedAt }
}

export function testMessage(webhookId: string, timestamp: string): string {
  return textOf({ type: TEST_EVENT, timestamp, data: { webhookId } })
}
