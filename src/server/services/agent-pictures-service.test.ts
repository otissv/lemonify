// @vitest-environment node
import { Readable } from 'node:stream'

import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { WorkerPool } from '@/features/ai/ai-tools'

import { MemoryJobDao } from '../dao/memory/job-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { ErrorKind } from '../errors.ts'
import { JobKind, JobState } from '../jobs/job-types.ts'
import type { JobResult } from '../jobs/job-types.ts'
import { FixedClock, SequenceIds } from '../testing/fakes.ts'
import { unused } from '../testing/unused.ts'
import { SMALL_PICTURE_SIDE } from '../tools/small-picture.ts'
import { AgentPicturesService } from './agent-pictures-service.ts'
import { JobService } from './job-service.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const NOW = '2026-12-01T00:00:00.000Z'
const WAIT_MS = 100
const SIZE = { width: 2000, height: 1000 }
const PREVIEW: JobResult = {
  kind: JobKind.Preview,
  key: 'key',
  ...SIZE,
  pendingStepIds: [],
  waitingLayerIds: [],
  outOfDateDepthIds: [],
  problems: [],
}

type Dependencies = ConstructorParameters<typeof AgentPicturesService>[0]
type Outcome = Parameters<MemoryJobDao['finish']>[1]

let jobDao: MemoryJobDao
let jobs: JobService
/** What happens to each preview job in turn; one with nothing stays waiting. */
let outcomes: Outcome[]
let asked: Array<{ throughStepId?: string }>

beforeEach(() => {
  outcomes = []
  asked = []
  jobDao = new MemoryJobDao()
  jobs = new JobService({
    jobs: jobDao,
    clock: new FixedClock(),
    ids: new SequenceIds('job'),
    maxWaitingPerUser: 10,
    onQueued: () => undefined,
    followIntervalMs: 5,
  })
})

async function requestPreview(
  _actor: Actor,
  documentId: string,
  options: { throughStepId?: string } = {},
) {
  asked.push(options)
  const [job] = await jobs.enqueue(ANN, [
    {
      kind: JobKind.Preview,
      payload: { kind: JobKind.Preview, documentId, revision: 0 },
      pool: WorkerPool.Cpu,
      groupKey: documentId,
      documentId,
    },
  ])
  if (job === undefined) throw new Error('Nothing was queued.')
  const outcome = outcomes.shift()
  if (outcome !== undefined) {
    await jobDao.claim(job.id, 'worker', NOW)
    await jobDao.finish(job.id, outcome, [], NOW)
  }
  return jobs.get(ANN, job.id)
}

function service(more: Partial<Dependencies> = {}): AgentPicturesService {
  return new AgentPicturesService({
    jobs,
    renders: unused<Dependencies['renders']>('renders', {
      requestPreview,
      fetch: async () => {
        const png = await sharp({
          create: { ...SIZE, channels: 3, background: 'red' },
        })
          .png()
          .toBuffer()
        return { stream: Readable.from([png]), mediaType: 'image/png' }
      },
    }),
    copies: unused('copies'),
    workflows: unused('workflows'),
    waitMs: WAIT_MS,
    ...more,
  })
}

const LOOK = { kind: 'document', id: 'doc-1' }

describe('what agents see', () => {
  it('is the picture made small, with the size it really has', async () => {
    outcomes = [{ state: JobState.Done, result: PREVIEW }]
    const seen = await service().look(ANN, { ...LOOK, stepId: 'step-1' })
    expect(asked).toEqual([{ throughStepId: 'step-1' }])
    expect(seen).toMatchObject({ ...SIZE, notes: {} })
    expect(await sharp(seen.data).metadata()).toMatchObject({
      format: 'webp',
      width: SMALL_PICTURE_SIDE,
      height: SMALL_PICTURE_SIDE / 2,
    })
  })

  it('comes with a word on AI steps that were not run and on what went wrong', async () => {
    const problems = [{ stepId: 'step-2', message: 'The LUT is gone.' }]
    outcomes = [
      {
        state: JobState.Done,
        result: { ...PREVIEW, pendingStepIds: ['step-1'], problems },
      },
    ]
    const { notes } = await service().look(ANN, LOOK)
    expect(notes).toEqual({ aiStepsNotRun: ['step-1'], problems })
  })

  it('is asked for again when the person’s own tab took its place', async () => {
    outcomes = [
      { state: JobState.Cancelled },
      { state: JobState.Done, result: PREVIEW },
    ]
    await service().look(ANN, LOOK)
    expect(asked).toHaveLength(2)
  })

  it('says why it could not be drawn, or that it is not ready yet', async () => {
    outcomes = [{ state: JobState.Failed, error: 'The image is broken.' }]
    await expect(service().look(ANN, LOOK)).rejects.toThrow(
      'The image is broken.',
    )
    await expect(service().look(ANN, LOOK)).rejects.toMatchObject({
      kind: ErrorKind.Unavailable,
    })
  })

  it('stops waiting once the agent has gone', async () => {
    const started = Date.now()
    await expect(
      service({ waitMs: 60_000 }).look(ANN, LOOK, AbortSignal.timeout(20)),
    ).rejects.toMatchObject({ kind: ErrorKind.Unavailable })
    expect(Date.now() - started).toBeLessThan(5000)
  })

  it('is a library image or a result from its small copy', async () => {
    const small = {
      data: Buffer.from('small'),
      mediaType: 'image/webp',
      ...SIZE,
    } as const
    const sourceOverview = vi.fn(async () => small)
    const resultOverview = vi.fn(async () => small)
    const pictures = service({ copies: { sourceOverview, resultOverview } })
    expect(await pictures.look(ANN, { kind: 'image', id: 'cat' })).toEqual({
      ...small,
      notes: {},
    })
    await pictures.look(ANN, { kind: 'result', id: 'res' })
    expect(sourceOverview).toHaveBeenCalledWith(ANN, 'cat', undefined)
    expect(resultOverview).toHaveBeenCalledWith(ANN, 'res', undefined)
  })

  it('is refused for a kind there is not', async () => {
    await expect(
      service().look(ANN, { kind: 'folder', id: 'a' }),
    ).rejects.toMatchObject({ kind: ErrorKind.Validation })
  })
})
