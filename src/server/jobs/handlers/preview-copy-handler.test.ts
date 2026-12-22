import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { job as jobRecord } from '../../dao/contract/job-dao.contract.ts'
import { MemoryResultDao } from '../../dao/memory/result-dao.ts'
import { MemorySourceDao } from '../../dao/memory/source-dao.ts'
import { MemoryStore } from '../../dao/memory/store.ts'
import { ResultKind } from '../../dao/result-dao.ts'
import type { ResultRecord } from '../../dao/result-dao.ts'
import type { SourceRecord } from '../../dao/source-dao.ts'
import { MemoryLogger } from '../../http/logger.ts'
import { ResultService } from '../../services/result-service.ts'
import { RenderKind, FileRenderStore } from '../../tools/render-store.ts'
import {
  FakeImageEngine,
  FixedClock,
  MemoryResultStore,
  MemorySourceStore,
  RecordingPublisher,
  SequenceIds,
} from '../../testing/fakes.ts'
import type { JobItem, JobReport } from '../job-handler.ts'
import { JobKind, JobState, PreviewCopyOf } from '../job-types.ts'
import type { PreviewCopyImage } from '../job-types.ts'
import { PreviewCopyHandler } from './preview-copy-handler.ts'

const HASH = 'c'.repeat(64)
const RESULT_KEY = 'd'.repeat(64)

let directory: string
let sources: MemorySourceDao
let sourceStore: MemorySourceStore
let resultDao: MemoryResultDao
let resultStore: MemoryResultStore
let renders: FileRenderStore
let engine: FakeImageEngine
let handler: PreviewCopyHandler

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-copy-handler-'))
  sources = new MemorySourceDao(new MemoryStore())
  sourceStore = new MemorySourceStore()
  resultDao = new MemoryResultDao()
  resultStore = new MemoryResultStore()
  renders = new FileRenderStore(directory, Number.MAX_SAFE_INTEGER)
  engine = new FakeImageEngine()
  const results = new ResultService({
    results: resultDao,
    store: resultStore,
    clock: new FixedClock(),
    ids: new SequenceIds('res'),
    maxBytesPerUser: Number.MAX_SAFE_INTEGER,
    changes: new RecordingPublisher(),
    previewCopies: { request: async () => {} },
  })
  handler = new PreviewCopyHandler({
    sources,
    sourceStore,
    results,
    renders,
    engine,
    logger: new MemoryLogger(),
  })
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

async function addSource(ownerId = 'ann'): Promise<SourceRecord> {
  const { source } = await sources.insert({
    id: 'src-1',
    ownerId,
    contentHash: HASH,
    fileName: 'cat.png',
    mediaType: 'image/png',
    bytes: 5,
    width: 40,
    height: 30,
    createdAt: '2026-12-01T00:00:00.000Z',
  })
  sourceStore.files.set(HASH, Buffer.from('cat'))
  return source
}

async function addAiResult(): Promise<ResultRecord> {
  const record: ResultRecord = {
    id: 'res-1',
    ownerId: 'ann',
    kind: ResultKind.AiStep,
    key: RESULT_KEY,
    documentId: 'doc-1',
    stepId: 'step-1',
    workflowRunId: null,
    fileName: 'cat-upscale.png',
    mediaType: 'image/png',
    bytes: 6,
    createdAt: '2026-12-01T00:00:00.000Z',
  }
  await resultDao.insert(record)
  resultStore.files.set(RESULT_KEY, 'pixels')
  return record
}

function itemFor(image: PreviewCopyImage, ownerId = 'ann'): JobItem {
  return {
    job: jobRecord({
      kind: JobKind.PreviewCopy,
      ownerId,
      documentId: null,
      groupKey: ownerId,
      payload: { kind: JobKind.PreviewCopy, image },
    }),
    context: {
      signal: new AbortController().signal,
      setProgress() {},
      ranOnCpu() {},
    },
  }
}

async function runOne(item: JobItem): Promise<JobReport> {
  const [report] = await handler.run([item])
  if (report === undefined) throw new Error('The handler gave no report.')
  return report
}

async function storedFiles(): Promise<string[]> {
  const folder = path.join(directory, RenderKind.PreviewCopy)
  try {
    return (await readdir(folder)).sort()
  } catch {
    return []
  }
}

describe('PreviewCopyHandler', () => {
  it('makes the preview copy of an uploaded image, named by its content, with the size of the image itself', async () => {
    const source = await addSource()

    const report = await runOne(
      itemFor({ of: PreviewCopyOf.Source, sourceId: source.id }),
    )

    expect(report.outcome).toEqual({
      state: JobState.Done,
      result: { kind: JobKind.PreviewCopy, key: HASH },
    })
    expect(engine.copies).toEqual([
      {
        input: await sourceStore.pathOf(HASH),
        output: expect.stringContaining(RenderKind.PreviewCopy),
      },
    ])
    expect(await renders.find(RenderKind.PreviewCopy, HASH)).toBeDefined()
    expect(await renders.size(RenderKind.PreviewCopy, HASH)).toEqual({
      width: 40,
      height: 30,
    })
  })

  it('makes the preview copy of an AI result, named by the result key', async () => {
    await addAiResult()

    const report = await runOne(
      itemFor({ of: PreviewCopyOf.Result, key: RESULT_KEY }),
    )

    expect(report.outcome).toEqual({
      state: JobState.Done,
      result: { kind: JobKind.PreviewCopy, key: RESULT_KEY },
    })
    expect(engine.copies[0]?.input).toBe(await resultStore.pathOf(RESULT_KEY))
    expect(await renders.find(RenderKind.PreviewCopy, RESULT_KEY)).toBeDefined()
  })

  it('makes a copy only once', async () => {
    const source = await addSource()
    const image = { of: PreviewCopyOf.Source, sourceId: source.id } as const

    await runOne(itemFor(image))
    const again = await runOne(itemFor(image))

    expect(again.outcome.state).toBe(JobState.Done)
    expect(engine.copies).toHaveLength(1)
  })

  it('makes a copy again when the record of its size is gone, as its tiles cannot be read without it', async () => {
    const source = await addSource()
    const image = { of: PreviewCopyOf.Source, sourceId: source.id } as const
    await runOne(itemFor(image))
    await rm(path.join(directory, RenderKind.PreviewCopy, `${HASH}.size.json`))

    await runOne(itemFor(image))

    expect(engine.copies).toHaveLength(2)
    expect(await renders.size(RenderKind.PreviewCopy, HASH)).toEqual({
      width: 40,
      height: 30,
    })
  })

  it('refuses an image that is not the owner’s, and makes nothing', async () => {
    const source = await addSource('bea')

    const report = await runOne(
      itemFor({ of: PreviewCopyOf.Source, sourceId: source.id }),
    )

    expect(report.outcome).toEqual({
      state: JobState.Failed,
      error: 'That image does not exist.',
    })
    expect(engine.copies).toEqual([])
    expect(await storedFiles()).toEqual([])
  })

  it('refuses an AI result that is not there', async () => {
    const report = await runOne(
      itemFor({ of: PreviewCopyOf.Result, key: RESULT_KEY }),
    )

    expect(report.outcome).toEqual({
      state: JobState.Failed,
      error: 'That AI result does not exist.',
    })
    expect(engine.copies).toEqual([])
  })

  it('leaves nothing half made when the copy fails', async () => {
    const source = await addSource()
    engine.failWith = new Error('The image could not be read.')

    const report = await runOne(
      itemFor({ of: PreviewCopyOf.Source, sourceId: source.id }),
    )

    expect(report.outcome.state).toBe(JobState.Failed)
    expect(await storedFiles()).toEqual([])
  })
})
