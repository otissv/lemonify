import { describe, expect, it } from 'vitest'

import type { App } from '../../src/server/composition.ts'
import {
  JobKind,
  JobState,
  RAN_ON_CPU_NOTICE,
} from '../../src/server/jobs/job-types.ts'
import type { JobView } from '../../src/server/services/job-service.ts'
import { waitForJob } from './wait-for-job.ts'

function appEnding(ranOnCpu: boolean): App {
  const view: JobView = {
    id: 'j',
    kind: JobKind.AiMask,
    state: JobState.Done,
    progress: 1,
    ranOnCpu,
    result: null,
    error: null,
    documentId: 'd',
    workflowRunId: null,
    createdAt: '2026-12-13T00:00:00.000Z',
    startedAt: null,
    finishedAt: null,
  }
  const jobs: Pick<App['jobs'], 'waitFor'> = { waitFor: async () => view }
  return { jobs } as unknown as App
}

const ACTOR = { userId: 'ann', name: 'Ann' }

describe('waitForJob', () => {
  it('says the model ran on the CPU when it did (AI tools decision 49)', async () => {
    const lines: string[] = []
    await waitForJob(appEnding(true), ACTOR, 'j', (line) => lines.push(line))
    expect(lines).toEqual([`${RAN_ON_CPU_NOTICE}\n`])
  })

  it('says nothing when it ran on the graphics card', async () => {
    const lines: string[] = []
    const done = await waitForJob(appEnding(false), ACTOR, 'j', (line) =>
      lines.push(line),
    )
    expect(lines).toEqual([])
    expect(done.state).toBe(JobState.Done)
  })
})
