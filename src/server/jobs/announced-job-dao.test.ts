import { beforeEach, describe, expect, it } from 'vitest'

import { job } from '../dao/contract/job-dao.contract.ts'
import { MemoryJobDao } from '../dao/memory/job-dao.ts'
import { RecordingPublisher } from '../testing/fakes.ts'
import { AnnouncedJobDao } from './announced-job-dao.ts'
import { JobState } from './job-types.ts'

const NOW = '2026-12-01T00:00:00.000Z'
const OWNER = 'owner-1'

/**
 * Every Job that ends is announced to its owner on the live-update channel,
 * so a tab waiting for a picture hears it at once instead of asking every
 * 500 ms (section 3 of the browser preview to-do).
 */
describe('AnnouncedJobDao', () => {
  let changes: RecordingPublisher
  let jobs: AnnouncedJobDao

  beforeEach(async () => {
    changes = new RecordingPublisher()
    jobs = new AnnouncedJobDao(new MemoryJobDao(), changes)
    await jobs.enqueue([job({ id: 'job-1', ownerId: OWNER })])
  })

  it('announces a Job that finished to its owner', async () => {
    await jobs.claim('job-1', 'claim', NOW)

    const finished = await jobs.finish(
      'job-1',
      { state: JobState.Failed, error: 'no' },
      [],
      NOW,
    )

    expect(finished).toBe(true)
    expect(changes.sent).toEqual([
      { userId: OWNER, event: { type: 'job.finished', jobId: 'job-1' } },
    ])
  })

  it('announces nothing when the Job was no longer running', async () => {
    const finished = await jobs.finish(
      'job-1',
      { state: JobState.Failed, error: 'no' },
      [],
      NOW,
    )

    expect(finished).toBe(false)
    expect(changes.sent).toEqual([])
  })

  it('announces a waiting Job that was cancelled, which ends at once', async () => {
    expect(await jobs.requestCancel('job-1', NOW)).toBe('cancelled')

    expect(changes.eventsFor(OWNER)).toEqual([
      { type: 'job.finished', jobId: 'job-1' },
    ])
  })

  it('leaves a running Job asked to stop to be announced when it ends', async () => {
    await jobs.claim('job-1', 'claim', NOW)

    expect(await jobs.requestCancel('job-1', NOW)).toBe('requested')
    expect(await jobs.requestCancel('missing', NOW)).toBe('finished')

    expect(changes.sent).toEqual([])
  })

  it('says a workflow run got further when one of its Jobs starts and ends', async () => {
    await jobs.enqueue([
      job({ id: 'job-2', ownerId: OWNER, workflowRunId: 'run-1' }),
    ])
    const further = { type: 'run.changed', runId: 'run-1' }

    expect(await jobs.claim('job-2', 'claim', NOW)).toBe(true)
    expect(changes.eventsFor(OWNER)).toEqual([further])
    expect(await jobs.claim('job-2', 'other', NOW)).toBe(false)

    await jobs.finish('job-2', { state: JobState.Failed, error: 'no' }, [], NOW)
    expect(changes.eventsFor(OWNER)).toEqual([
      further,
      { type: 'job.finished', jobId: 'job-2' },
      further,
    ])
  })

  it('reads and queues as the store does', async () => {
    expect((await jobs.findById('job-1'))?.state).toBe(JobState.Waiting)
    expect(await jobs.countWaitingForOwner(OWNER)).toBe(1)
    expect(changes.sent).toEqual([])
  })
})
