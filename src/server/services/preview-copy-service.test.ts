import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { text } from 'node:stream/consumers'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { WorkerPool } from '@/features/ai/ai-tools'

import { MemoryJobDao } from '../dao/memory/job-dao.ts'
import { MemoryResultDao } from '../dao/memory/result-dao.ts'
import { MemorySourceDao } from '../dao/memory/source-dao.ts'
import { MemoryStore } from '../dao/memory/store.ts'
import { ResultKind } from '../dao/result-dao.ts'
import type { ResultRecord } from '../dao/result-dao.ts'
import type { SourceRecord } from '../dao/source-dao.ts'
import { NotFoundError, UnavailableError } from '../errors.ts'
import { MemoryLogger } from '../http/logger.ts'
import { JobKind, JobState, PreviewCopyOf } from '../jobs/job-types.ts'
import type { JobRecord, PreviewCopyImage } from '../jobs/job-types.ts'
import { FixedClock, SequenceIds } from '../testing/fakes.ts'
import { FileRenderStore, RenderKind } from '../tools/render-store.ts'
import { JobService } from './job-service.ts'
import { PreviewCopyService } from './preview-copy-service.ts'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const HASH = 'a'.repeat(64)
const RESULT_KEY = 'b'.repeat(64)
const EXPORT_KEY = 'e'.repeat(64)
const NOW = '2026-12-01T00:00:00.000Z'
const WAIT_MS = 300
const COPY = 'the preview copy'

/** What the CPU worker does with a preview copy Job in these tests. */
type WorkerMode = 'make' | 'fail' | 'hold'

let directory: string
let jobDao: MemoryJobDao
let sources: MemorySourceDao
let results: MemoryResultDao
let renders: FileRenderStore
let logger: MemoryLogger
let jobs: JobService
let service: PreviewCopyService
let mode: WorkerMode
let source: SourceRecord
/** The worker runs of this test, finished before its folder goes. */
let working: Array<Promise<void>>

/** Stores the copy and finishes the Job, as a CPU worker would. */
async function work(job: JobRecord): Promise<void> {
  if (job.payload.kind !== JobKind.PreviewCopy || mode === 'hold') return
  if (!(await jobDao.claim(job.id, 'worker', NOW))) return
  if (mode === 'fail') {
    await jobDao.finish(
      job.id,
      { state: JobState.Failed, error: 'The image could not be read.' },
      [],
      NOW,
    )
    return
  }
  const { image } = job.payload
  const key = image.of === PreviewCopyOf.Source ? source.contentHash : image.key
  const target = await renders.reserve(RenderKind.PreviewCopy, key)
  await writeFile(target.partial, COPY)
  await renders.commit(target, { width: 40, height: 30 })
  await jobDao.finish(
    job.id,
    { state: JobState.Done, result: { kind: JobKind.PreviewCopy, key } },
    [],
    NOW,
  )
}

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-copy-service-'))
  jobDao = new MemoryJobDao()
  const memory = new MemoryStore()
  sources = new MemorySourceDao(memory)
  results = new MemoryResultDao()
  renders = new FileRenderStore(directory, Number.MAX_SAFE_INTEGER)
  logger = new MemoryLogger()
  mode = 'make'
  working = []
  jobs = new JobService({
    jobs: jobDao,
    clock: new FixedClock(),
    ids: new SequenceIds('job'),
    maxWaitingPerUser: 1,
    followIntervalMs: 5,
    onQueued: (queued) => {
      for (const job of queued) later(job, 20)
    },
  })
  service = new PreviewCopyService({
    sources,
    results,
    jobs,
    jobDao,
    renders,
    logger,
    waitMs: WAIT_MS,
  })
  source = (
    await sources.insert({
      id: 'src-1',
      ownerId: 'ann',
      contentHash: HASH,
      fileName: 'cat.png',
      mediaType: 'image/png',
      bytes: 5,
      width: 40,
      height: 30,
      createdAt: NOW,
    })
  ).source
})

afterEach(async () => {
  mode = 'hold'
  await Promise.all(working)
  await rm(directory, { recursive: true, force: true })
})

/** Has the worker take the job after a moment, as a worker process would. */
function later(job: JobRecord, ms: number): void {
  working.push(
    new Promise<void>((resolve, reject) => {
      setTimeout(() => work(job).then(resolve, reject), ms)
    }),
  )
}

async function addResult(kind: ResultKind, key: string): Promise<ResultRecord> {
  const record: ResultRecord = {
    id: `res-${kind}`,
    ownerId: 'ann',
    kind,
    key,
    documentId: 'doc-1',
    stepId: 'step-1',
    workflowRunId: null,
    fileName: 'out.png',
    mediaType: 'image/png',
    bytes: 6,
    createdAt: NOW,
  }
  await results.insert(record)
  return record
}

async function copyJobs(): Promise<JobRecord[]> {
  return jobDao.listActive({ kinds: [JobKind.PreviewCopy] })
}

async function storeCopy(key: string): Promise<void> {
  const target = await renders.reserve(RenderKind.PreviewCopy, key)
  await writeFile(target.partial, COPY)
  await renders.commit(target, { width: 40, height: 30 })
}

const SOURCE_IMAGE: PreviewCopyImage = {
  of: PreviewCopyOf.Source,
  sourceId: 'src-1',
}

describe('PreviewCopyService.request', () => {
  it('queues one CPU job to make the image’s copy, outside the owner’s limit on waiting jobs', async () => {
    mode = 'hold'
    await jobs.enqueue(ANN, [
      {
        kind: JobKind.Preview,
        payload: { kind: JobKind.Preview, documentId: 'doc-1', revision: 0 },
        pool: WorkerPool.Cpu,
        groupKey: 'doc-1',
        documentId: 'doc-1',
      },
    ])

    await service.request(ANN, SOURCE_IMAGE)

    const [queued, ...others] = await copyJobs()
    expect(others).toEqual([])
    expect(queued).toMatchObject({
      ownerId: 'ann',
      pool: WorkerPool.Cpu,
      state: JobState.Waiting,
      payload: { kind: JobKind.PreviewCopy, image: SOURCE_IMAGE },
    })
  })

  it('does not queue it again while one is waiting', async () => {
    mode = 'hold'
    await service.request(ANN, SOURCE_IMAGE)
    await service.request(ANN, SOURCE_IMAGE)

    expect(await copyJobs()).toHaveLength(1)
  })

  it('does not queue it when the copy is made already', async () => {
    await storeCopy(HASH)

    await service.request(ANN, SOURCE_IMAGE)

    expect(await copyJobs()).toEqual([])
  })

  it('logs a copy it cannot queue instead of failing what stored the image, as the copy is made when asked for', async () => {
    jobDao.enqueue = async () => {
      throw new Error('The database is gone.')
    }

    await expect(service.request(ANN, SOURCE_IMAGE)).resolves.toBeUndefined()

    expect(logger.lines).toContainEqual({
      level: 'error',
      message: 'A preview copy could not be queued',
      fields: { userId: 'ann', detail: 'The database is gone.' },
    })
  })
})

describe('PreviewCopyService.openForSource', () => {
  it('gives the copy made already, as a WebP, without queueing anything', async () => {
    await storeCopy(HASH)

    const opened = await service.openForSource(ANN, source.id)

    expect(opened.mediaType).toBe('image/webp')
    expect(opened.bytes).toBe(COPY.length)
    expect(opened.pictureSize).toEqual({ width: 40, height: 30 })
    expect(await text(opened.stream)).toBe(COPY)
    expect(await copyJobs()).toEqual([])
  })

  it('answers another User, or an image that is not there, as if it did not exist', async () => {
    await storeCopy(HASH)

    await expect(service.openForSource(BEA, source.id)).rejects.toThrow(
      new NotFoundError('That image does not exist.'),
    )
    await expect(service.openForSource(ANN, 'src-missing')).rejects.toThrow(
      new NotFoundError('That image does not exist.'),
    )
  })

  it('makes a copy that is not there yet in a CPU worker and gives it once it is made', async () => {
    const opened = await service.openForSource(ANN, source.id)

    expect(await text(opened.stream)).toBe(COPY)
    const [made] = await jobDao.list('ann', { kind: JobKind.PreviewCopy })
    expect(made?.state).toBe(JobState.Done)
  })

  it('waits for the job already queued rather than queueing another', async () => {
    mode = 'hold'
    await service.request(ANN, SOURCE_IMAGE)
    const [queued] = await copyJobs()
    if (queued === undefined) throw new Error('No job was queued.')

    const opening = service.openForSource(ANN, source.id)
    mode = 'make'
    later(queued, 50)

    expect(await text((await opening).stream)).toBe(COPY)
    expect(
      await jobDao.list('ann', { kind: JobKind.PreviewCopy }),
    ).toHaveLength(1)
  })

  it('says the copy could not be made when its job fails', async () => {
    mode = 'fail'

    await expect(service.openForSource(ANN, source.id)).rejects.toThrow(
      new UnavailableError('The preview copy could not be made.'),
    )
  })

  it('stops waiting after a while and leaves the job queued, so asking again picks it up', async () => {
    mode = 'hold'

    await expect(service.openForSource(ANN, source.id)).rejects.toThrow(
      new UnavailableError('The preview copy is not ready yet. Try again.'),
    )
    expect(await copyJobs()).toHaveLength(1)
  })

  it('stops waiting when the browser goes away', async () => {
    mode = 'hold'
    const leaving = new AbortController()
    const opening = service.openForSource(ANN, source.id, leaving.signal)
    leaving.abort()

    await expect(opening).rejects.toThrow(
      new UnavailableError('The preview copy is not ready yet. Try again.'),
    )
  })
})

describe('PreviewCopyService.openForResult', () => {
  it('gives the copy of an AI result by its key, making it when it is not there', async () => {
    await addResult(ResultKind.AiStep, RESULT_KEY)

    const opened = await service.openForResult(ANN, RESULT_KEY)

    expect(await text(opened.stream)).toBe(COPY)
    expect(opened.pictureSize).toEqual({ width: 40, height: 30 })
    const [made] = await jobDao.list('ann', { kind: JobKind.PreviewCopy })
    expect(made?.payload).toEqual({
      kind: JobKind.PreviewCopy,
      image: { of: PreviewCopyOf.Result, key: RESULT_KEY },
    })
  })

  it('answers another User, a key with no result, or a result that is not an AI result, as if it did not exist', async () => {
    await addResult(ResultKind.AiStep, RESULT_KEY)
    await addResult(ResultKind.Export, EXPORT_KEY)
    const missing = new NotFoundError('That AI result does not exist.')

    await expect(service.openForResult(BEA, RESULT_KEY)).rejects.toThrow(
      missing,
    )
    await expect(service.openForResult(ANN, 'f'.repeat(64))).rejects.toThrow(
      missing,
    )
    await expect(service.openForResult(ANN, EXPORT_KEY)).rejects.toThrow(
      missing,
    )
    await expect(service.openForResult(ANN, '../../etc')).rejects.toThrow(
      missing,
    )
    expect(await copyJobs()).toEqual([])
  })
})
