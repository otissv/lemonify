import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { followJob, waitForJob } from '@/features/jobs/follow-job'
import { jobEnded, jobsMayHaveEnded } from '@/features/jobs/job-ends'
import { getJobs } from '@/features/jobs/job-functions'
import { JobKind, JobState } from '@/server/jobs/job-types'
import type { JobView } from '@/server/services/job-service'

vi.mock('@/features/jobs/job-functions', () => ({ getJobs: vi.fn() }))

function job(state: JobState, progress: number): JobView {
  return {
    id: 'j1',
    kind: JobKind.Preview,
    state,
    progress,
    ranOnCpu: false,
    result: null,
    error: null,
    documentId: 'd1',
    workflowRunId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    finishedAt: null,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  jobsMayHaveEnded()
  vi.useRealTimers()
  vi.resetAllMocks()
})

describe('followJob', () => {
  it('reports each change and returns the job that ended', async () => {
    vi.mocked(getJobs)
      .mockResolvedValueOnce([job(JobState.Waiting, 0)])
      .mockResolvedValueOnce([job(JobState.Running, 0.5)])
      .mockResolvedValueOnce([job(JobState.Running, 0.5)])
      .mockResolvedValueOnce([job(JobState.Done, 1)])
    const seen: string[] = []
    const promise = followJob('j1', new AbortController().signal, (update) => {
      seen.push(`${update.state}:${update.progress}`)
    })
    await vi.runAllTimersAsync()
    expect((await promise)?.state).toBe(JobState.Done)
    expect(seen).toEqual(['waiting:0', 'running:0.5', 'done:1'])
  })

  it('reads at once when the live-update channel says the job ended', async () => {
    vi.mocked(getJobs)
      .mockResolvedValueOnce([job(JobState.Running, 0.5)])
      .mockResolvedValueOnce([job(JobState.Done, 1)])
    const promise = followJob('j1', new AbortController().signal, () => {})
    await vi.advanceTimersByTimeAsync(1)

    jobEnded('j1')
    await vi.advanceTimersByTimeAsync(1)

    expect((await promise)?.state).toBe(JobState.Done)
  })

  it('stops quietly when aborted', async () => {
    vi.mocked(getJobs).mockResolvedValue([job(JobState.Running, 0.1)])
    const controller = new AbortController()
    const promise = followJob('j1', controller.signal, () => {})
    await vi.advanceTimersByTimeAsync(10)
    controller.abort()
    await vi.runAllTimersAsync()
    expect(await promise).toBeUndefined()
  })
})

/**
 * A picture the browser waits for is announced on the live-update channel
 * when it is made, in place of being asked for every 500 ms (section 3 of the
 * browser preview to-do).
 */
describe('waitForJob', () => {
  it('reads the job once, then again only when it is announced as ended', async () => {
    vi.mocked(getJobs)
      .mockResolvedValueOnce([job(JobState.Waiting, 0)])
      .mockResolvedValueOnce([job(JobState.Done, 1)])
    const promise = waitForJob('j1', new AbortController().signal)

    await vi.advanceTimersByTimeAsync(10_000)
    expect(getJobs).toHaveBeenCalledTimes(1)

    jobEnded('j1')
    expect((await promise)?.state).toBe(JobState.Done)
    expect(getJobs).toHaveBeenCalledTimes(2)
  })

  it('returns at once a job that has already ended', async () => {
    vi.mocked(getJobs).mockResolvedValueOnce([job(JobState.Failed, 0)])

    const ended = await waitForJob('j1', new AbortController().signal)

    expect(ended?.state).toBe(JobState.Failed)
  })

  it('hears an announcement made while it was reading', async () => {
    let answer: (jobs: JobView[]) => void = () => undefined
    vi.mocked(getJobs)
      .mockImplementationOnce(
        () => new Promise<JobView[]>((resolve) => (answer = resolve)),
      )
      .mockResolvedValueOnce([job(JobState.Done, 1)])
    const promise = waitForJob('j1', new AbortController().signal)
    await vi.advanceTimersByTimeAsync(1)

    jobEnded('j1')
    answer([job(JobState.Running, 0)])

    expect((await promise)?.state).toBe(JobState.Done)
  })

  it('reads again when the tab catches up after a time with no connection', async () => {
    vi.mocked(getJobs)
      .mockResolvedValueOnce([job(JobState.Running, 0)])
      .mockResolvedValueOnce([job(JobState.Done, 1)])
    const promise = waitForJob('j1', new AbortController().signal)
    await vi.advanceTimersByTimeAsync(1)

    jobsMayHaveEnded()

    expect((await promise)?.state).toBe(JobState.Done)
  })

  it('stops quietly when aborted', async () => {
    vi.mocked(getJobs).mockResolvedValue([job(JobState.Running, 0)])
    const controller = new AbortController()
    const promise = waitForJob('j1', controller.signal)
    await vi.advanceTimersByTimeAsync(1)

    controller.abort()

    expect(await promise).toBeUndefined()
    expect(getJobs).toHaveBeenCalledTimes(1)
  })

  it('fails for a job that does not exist', async () => {
    vi.mocked(getJobs).mockResolvedValueOnce([])

    await expect(
      waitForJob('j1', new AbortController().signal),
    ).rejects.toThrow('That job does not exist.')
  })
})
