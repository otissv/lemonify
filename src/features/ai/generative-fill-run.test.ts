import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { JobKind, JobState } from '@/server/jobs/job-types'

const queueGenerativeFill = vi.fn()
const followJob = vi.fn()
const cancelJob = vi.fn()

vi.mock('@/features/ai/generative-fill-functions', () => ({
  queueGenerativeFill,
}))
vi.mock('@/features/jobs/follow-job', () => ({ followJob }))
vi.mock('@/features/jobs/job-functions', () => ({ cancelJob }))

const { GenerativeFillRun, GenerativeFillError, GenerativeFillPhase } =
  await import('./generative-fill-run.ts')

const PLACE = { documentId: 'doc', layerId: 'layer' }
const AREA = {
  strokes: [],
  rectangles: [{ left: 11, top: 21, width: 2, height: 2 }],
}

describe('generative fill on the website (AI tools decisions 104 and 105)', () => {
  beforeEach(() => {
    queueGenerativeFill.mockResolvedValue({ job: { id: 'job-1' }, seed: 99 })
    followJob.mockResolvedValue({
      id: 'job-1',
      kind: JobKind.AiLayer,
      state: JobState.Done,
      error: null,
    })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('queues the Job on the server with the prompt and seed, follows it to the end and gives the seed it used', async () => {
    const seen: Array<[string, number]> = []
    const seed = await new GenerativeFillRun(PLACE).generate(
      { area: AREA, prompt: 'a bench', seed: 5 },
      new AbortController().signal,
      (phase, fraction) => seen.push([phase, fraction]),
    )
    expect(seed).toBe(99)
    expect(queueGenerativeFill).toHaveBeenCalledWith({
      data: { ...PLACE, area: AREA, prompt: 'a bench', seed: 5 },
    })
    followJob.mock.calls[0]?.[2]({ progress: 0.25 })
    followJob.mock.calls[0]?.[2]({ progress: 0.5, ranOnCpu: true })
    expect(seen).toEqual([
      [GenerativeFillPhase.Working, 0.25],
      [GenerativeFillPhase.WorkingOnCpu, 0.5],
    ])
  })

  it('leaves the seed out when none is given, so the server picks a new one', async () => {
    await new GenerativeFillRun(PLACE).generate(
      { area: AREA, prompt: 'a bench' },
      new AbortController().signal,
      () => {},
    )
    expect(queueGenerativeFill.mock.calls[0]?.[0].data).not.toHaveProperty(
      'seed',
    )
  })

  it("says why the server's Job failed", async () => {
    followJob.mockResolvedValue({
      id: 'job-1',
      state: JobState.Failed,
      error: 'Generative fill failed.',
    })
    await expect(
      new GenerativeFillRun(PLACE).generate(
        { area: AREA, prompt: 'a' },
        new AbortController().signal,
        () => {},
      ),
    ).rejects.toThrow(GenerativeFillError)
  })

  it('cancels the Job when the person stops waiting, and gives no seed', async () => {
    const stop = new AbortController()
    followJob.mockImplementation(async () => {
      stop.abort()
      return undefined
    })
    const seed = await new GenerativeFillRun(PLACE).generate(
      { area: AREA, prompt: 'a' },
      stop.signal,
      () => {},
    )
    expect(seed).toBeUndefined()
    expect(cancelJob).toHaveBeenCalledWith({ data: { id: 'job-1' } })
  })
})
