import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { WorkerPool } from '@/features/ai/ai-tools'
import { TILE_SIZE } from '@/lib/images/tile-pyramid'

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
import { writePyramid } from '../tools/pyramid-file.ts'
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
const COPY_SIZE = { width: 40, height: 30 }
const COPY_PIXEL = [200, 100, 50, 255]
const FIRST_TILE = '0_0_0'
const COPY_INFO = { ...COPY_SIZE, tileSize: TILE_SIZE }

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
  await storeCopy(key)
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

/** Stores the copy as a pyramid of one colour, as the image engine would. */
async function storeCopy(key: string): Promise<void> {
  const data = Buffer.alloc(COPY_SIZE.width * COPY_SIZE.height * 4)
  for (let at = 0; at < data.length; at += 4) data.set(COPY_PIXEL, at)
  const target = await renders.reserve(RenderKind.PreviewCopy, key)
  await writePyramid({ data, ...COPY_SIZE }, target.partial)
  await renders.commit(target, COPY_SIZE)
}

/** The pixels of a tile as the browser would decode them. */
async function pixelsOf(tile: { data: Buffer; mediaType: string }) {
  expect(tile.mediaType).toBe('image/webp')
  const { data, info } = await sharp(tile.data)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return {
    size: [info.width, info.height],
    first: Array.from(data.subarray(0, 4)),
  }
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

describe('PreviewCopyService.sourceInfo', () => {
  it('gives the size of the copy made already and the side of its tiles, without queueing anything', async () => {
    await storeCopy(HASH)

    expect(await service.sourceInfo(ANN, source.id)).toEqual(COPY_INFO)
    expect(await copyJobs()).toEqual([])
  })

  it('answers another User, or an image that is not there, as if it did not exist', async () => {
    await storeCopy(HASH)
    const missing = new NotFoundError('That image does not exist.')

    await expect(service.sourceInfo(BEA, source.id)).rejects.toThrow(missing)
    await expect(service.sourceInfo(ANN, 'src-missing')).rejects.toThrow(
      missing,
    )
    await expect(
      service.sourceTile(BEA, source.id, FIRST_TILE),
    ).rejects.toThrow(missing)
  })

  it('makes a copy that is not there yet in a CPU worker and answers once it is made', async () => {
    expect(await service.sourceInfo(ANN, source.id)).toEqual(COPY_INFO)

    const [made] = await jobDao.list('ann', { kind: JobKind.PreviewCopy })
    expect(made?.state).toBe(JobState.Done)
  })

  it('waits for the job already queued rather than queueing another', async () => {
    mode = 'hold'
    await service.request(ANN, SOURCE_IMAGE)
    const [queued] = await copyJobs()
    if (queued === undefined) throw new Error('No job was queued.')

    const asking = service.sourceInfo(ANN, source.id)
    mode = 'make'
    later(queued, 50)

    expect(await asking).toEqual(COPY_INFO)
    expect(
      await jobDao.list('ann', { kind: JobKind.PreviewCopy }),
    ).toHaveLength(1)
  })

  it('says the copy could not be made when its job fails', async () => {
    mode = 'fail'

    await expect(service.sourceInfo(ANN, source.id)).rejects.toThrow(
      new UnavailableError('The preview copy could not be made.'),
    )
  })

  it('stops waiting after a while and leaves the job queued, so asking again picks it up', async () => {
    mode = 'hold'

    await expect(service.sourceInfo(ANN, source.id)).rejects.toThrow(
      new UnavailableError('The preview copy is not ready yet. Try again.'),
    )
    expect(await copyJobs()).toHaveLength(1)
  })

  it('stops waiting when the browser goes away', async () => {
    mode = 'hold'
    const leaving = new AbortController()
    const asking = service.sourceTile(
      ANN,
      source.id,
      FIRST_TILE,
      leaving.signal,
    )
    leaving.abort()

    await expect(asking).rejects.toThrow(
      new UnavailableError('The preview copy is not ready yet. Try again.'),
    )
  })
})

describe('PreviewCopyService.sourceTile', () => {
  it('gives a tile of the copy as a lossless WebP', async () => {
    await storeCopy(HASH)

    const tile = await service.sourceTile(ANN, source.id, FIRST_TILE)

    expect(await pixelsOf(tile)).toEqual({ size: [40, 30], first: COPY_PIXEL })
    expect(await copyJobs()).toEqual([])
  })

  it('makes the copy first when it is not there', async () => {
    const tile = await service.sourceTile(ANN, source.id, FIRST_TILE)

    expect(await pixelsOf(tile)).toEqual({ size: [40, 30], first: COPY_PIXEL })
  })

  it('answers a tile the copy does not have as missing', async () => {
    await storeCopy(HASH)

    await expect(service.sourceTile(ANN, source.id, '0_1_0')).rejects.toThrow(
      new NotFoundError('That tile does not exist.'),
    )
    await expect(service.sourceTile(ANN, source.id, '1_0_0')).rejects.toThrow(
      new NotFoundError('That tile does not exist.'),
    )
  })
})

describe('PreviewCopyService.resultInfo and resultTile', () => {
  it('give the copy of an AI result by its key, making it when it is not there', async () => {
    await addResult(ResultKind.AiStep, RESULT_KEY)

    expect(await service.resultInfo(ANN, RESULT_KEY)).toEqual(COPY_INFO)
    const tile = await service.resultTile(ANN, RESULT_KEY, FIRST_TILE)

    expect(await pixelsOf(tile)).toEqual({ size: [40, 30], first: COPY_PIXEL })
    const [made, ...others] = await jobDao.list('ann', {
      kind: JobKind.PreviewCopy,
    })
    expect(others).toEqual([])
    expect(made?.payload).toEqual({
      kind: JobKind.PreviewCopy,
      image: { of: PreviewCopyOf.Result, key: RESULT_KEY },
    })
  })

  it('answer another User, a key with no result, or a result that is not an AI result, as if it did not exist', async () => {
    await addResult(ResultKind.AiStep, RESULT_KEY)
    await addResult(ResultKind.Export, EXPORT_KEY)
    const missing = new NotFoundError('That AI result does not exist.')

    await expect(service.resultInfo(BEA, RESULT_KEY)).rejects.toThrow(missing)
    await expect(service.resultInfo(ANN, 'f'.repeat(64))).rejects.toThrow(
      missing,
    )
    await expect(service.resultInfo(ANN, EXPORT_KEY)).rejects.toThrow(missing)
    await expect(service.resultInfo(ANN, '../../etc')).rejects.toThrow(missing)
    await expect(
      service.resultTile(BEA, RESULT_KEY, FIRST_TILE),
    ).rejects.toThrow(missing)
    expect(await copyJobs()).toEqual([])
  })
})

describe('PreviewCopyService overviews', () => {
  it('are the whole image or result, made small, whatever kind of result it is', async () => {
    const result = await addResult(ResultKind.Export, EXPORT_KEY)
    await storeCopy(EXPORT_KEY)

    for (const seen of [
      await service.sourceOverview(ANN, source.id),
      await service.resultOverview(ANN, result.id),
    ]) {
      expect(seen).toMatchObject(COPY_SIZE)
      const { size } = await pixelsOf(seen)
      expect(size).toEqual([COPY_SIZE.width, COPY_SIZE.height])
    }
  })

  it('are only their owner’s', async () => {
    const result = await addResult(ResultKind.Export, EXPORT_KEY)

    await expect(service.sourceOverview(BEA, source.id)).rejects.toBeInstanceOf(
      NotFoundError,
    )
    await expect(service.resultOverview(BEA, result.id)).rejects.toBeInstanceOf(
      NotFoundError,
    )
  })

  it('say to ask again when the copy is not made in time', async () => {
    mode = 'hold'

    await expect(service.sourceOverview(ANN, source.id)).rejects.toBeInstanceOf(
      UnavailableError,
    )
  })
})
