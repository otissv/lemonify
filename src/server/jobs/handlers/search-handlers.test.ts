import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { defaultSearchModel } from '@/lib/ai/search-catalogue'
import type { SearchModel } from '@/lib/ai/search-catalogue'

import { AiEngineError } from '../../ai/ai-engine.ts'
import { UnreadablePictureError } from '../../ai/search-engine.ts'
import type { SearchEngine } from '../../ai/search-engine.ts'
import { job as jobRecord } from '../../dao/contract/job-dao.contract.ts'
import { MemorySearchDao } from '../../dao/memory/search-dao.ts'
import { MemorySourceDao } from '../../dao/memory/source-dao.ts'
import { MemoryStore } from '../../dao/memory/store.ts'
import { MemoryLogger } from '../../http/logger.ts'
import {
  FixedClock,
  MemorySourceStore,
  RecordingPublisher,
} from '../../testing/fakes.ts'
import type { JobItem, JobReport } from '../job-handler.ts'
import { JobKind, JobState } from '../job-types.ts'
import type { JobPayload } from '../job-types.ts'
import { SearchPicturesHandler, SearchTextHandler } from './search-handlers.ts'

const DIMENSIONS = 4
const MODEL: SearchModel = { ...defaultSearchModel(), dimensions: DIMENSIONS }

/** Gives each picture file the numbers it was told, and fails as it was told. */
class FakeSearchEngine implements SearchEngine {
  readonly model = MODEL
  readonly pictures: string[] = []
  readonly unreadable = new Set<string>()
  failing = false
  /** Called before each picture, so a test can act in the middle of a run. */
  beforePicture: () => void = () => {}

  async picture(file: string): Promise<Float32Array> {
    this.beforePicture()
    if (this.failing) throw new AiEngineError('Search by meaning failed.')
    if (this.unreadable.has(file)) throw new UnreadablePictureError()
    this.pictures.push(file)
    return Float32Array.of(1, 0, 0, 0)
  }

  async text(): Promise<Float32Array> {
    if (this.failing) throw new AiEngineError('Search by meaning failed.')
    return Float32Array.of(0, 1, 0, 0)
  }

  async close(): Promise<void> {}
}

let store: MemoryStore
let sources: MemorySourceDao
let search: MemorySearchDao
let sourceStore: MemorySourceStore
let engine: FakeSearchEngine
let changes: RecordingPublisher
let handler: SearchPicturesHandler
let progress: number[]
let controller: AbortController

beforeEach(async () => {
  store = new MemoryStore()
  sources = new MemorySourceDao(store)
  search = new MemorySearchDao(store)
  sourceStore = new MemorySourceStore()
  engine = new FakeSearchEngine()
  changes = new RecordingPublisher()
  progress = []
  controller = new AbortController()
  handler = new SearchPicturesHandler({
    sources,
    sourceStore,
    search,
    engine,
    changes,
    clock: new FixedClock(),
    logger: new MemoryLogger(),
  })
  for (const [index, id] of ['src-1', 'src-2', 'src-3'].entries())
    await addSource(id, 'ann', index)
  await addSource('bea-1', 'bea', 0)
})

afterEach(() => {
  controller.abort()
})

async function addSource(
  id: string,
  ownerId: string,
  day: number,
): Promise<void> {
  await sources.insert({
    id,
    ownerId,
    contentHash: `hash-${id}`,
    fileName: `${id}.png`,
    mediaType: 'image/png',
    bytes: 5,
    width: 4,
    height: 4,
    createdAt: `2026-12-0${day + 1}T00:00:00.000Z`,
  })
}

function item(payload: JobPayload, ownerId = 'ann'): JobItem {
  return {
    job: jobRecord({
      kind: payload.kind,
      ownerId,
      documentId: null,
      groupKey: ownerId,
      payload,
    }),
    context: {
      signal: controller.signal,
      setProgress: (fraction) => progress.push(fraction),
      ranOnCpu() {},
    },
  }
}

async function runOne(
  target: SearchPicturesHandler | SearchTextHandler,
  one: JobItem,
): Promise<JobReport> {
  const [report] = await target.run([one])
  if (report === undefined) throw new Error('The handler gave no report.')
  return report
}

function pictures(sourceId?: string, model = MODEL.name): JobPayload {
  return sourceId === undefined
    ? { kind: JobKind.SearchPictures, model }
    : { kind: JobKind.SearchPictures, model, sourceId }
}

describe('SearchPicturesHandler (AI tools decision 80)', () => {
  it("works out a new picture's numbers from its stored file, keeps them and tells the owner's tabs", async () => {
    const report = await runOne(handler, item(pictures('src-2')))
    expect(report.outcome).toEqual({
      state: JobState.Done,
      result: { kind: JobKind.SearchPictures, worked: 1 },
    })
    expect(engine.pictures).toEqual(['memory://hash-src-2'])
    expect([...((await search.numbersOf('src-2', MODEL.name)) ?? [])]).toEqual([
      1, 0, 0, 0,
    ])
    expect(changes.eventsFor('ann')).toEqual([{ type: 'search.changed' }])
  })

  it('does not work out a picture again', async () => {
    await search.put('src-2', MODEL.name, Float32Array.of(0, 1, 0, 0), '')
    const report = await runOne(handler, item(pictures('src-2')))
    expect(report.outcome).toMatchObject({ result: { worked: 0 } })
    expect(engine.pictures).toEqual([])
    expect(changes.sent).toEqual([])
  })

  it("leaves a picture that is gone or is someone else's", async () => {
    expect(
      (await runOne(handler, item(pictures('gone')))).outcome,
    ).toMatchObject({
      state: JobState.Done,
      result: { worked: 0 },
    })
    expect(
      (await runOne(handler, item(pictures('bea-1')))).outcome,
    ).toMatchObject({
      result: { worked: 0 },
    })
    expect(await search.has('bea-1', MODEL.name)).toBe(false)
  })

  it("works out every picture of the owner still waiting, oldest first, saying how far it is, and no one else's", async () => {
    await search.put('src-2', MODEL.name, Float32Array.of(0, 1, 0, 0), '')
    const report = await runOne(handler, item(pictures()))
    expect(report.outcome).toMatchObject({ result: { worked: 2 } })
    expect(engine.pictures).toEqual([
      'memory://hash-src-1',
      'memory://hash-src-3',
    ])
    expect(progress.at(-1)).toBe(1)
    expect(await search.countWaiting('ann', MODEL.name)).toBe(0)
    expect(await search.countWaiting('bea', MODEL.name)).toBe(1)
    expect(changes.eventsFor('ann').at(-1)).toEqual({ type: 'search.changed' })
  })

  it('remembers a picture the model cannot read and goes on with the rest', async () => {
    engine.unreadable.add('memory://hash-src-1')
    const report = await runOne(handler, item(pictures()))
    expect(report.outcome).toMatchObject({ result: { worked: 3 } })
    expect(engine.pictures).toEqual([
      'memory://hash-src-2',
      'memory://hash-src-3',
    ])
    expect(await search.has('src-1', MODEL.name)).toBe(true)
    expect(await search.numbersOf('src-1', MODEL.name)).toBeNull()
    expect(await search.countWaiting('ann', MODEL.name)).toBe(0)
  })

  it('fails without keeping anything when the model itself fails, so the pictures wait for the next try', async () => {
    engine.failing = true
    const report = await runOne(handler, item(pictures()))
    expect(report.outcome).toEqual({
      state: JobState.Failed,
      error: 'Search by meaning failed.',
    })
    expect(await search.countWaiting('ann', MODEL.name)).toBe(3)
  })

  it('stops between pictures when cancelled, keeping the picture it was working on', async () => {
    engine.beforePicture = () => {
      if (engine.pictures.length === 1) controller.abort()
    }
    const report = await runOne(handler, item(pictures()))
    expect(report.outcome).toEqual({ state: JobState.Cancelled })
    expect(engine.pictures).toHaveLength(2)
    expect(await search.waiting('ann', MODEL.name, 10)).toEqual(['src-3'])
  })

  it('does nothing for a model the server no longer uses', async () => {
    const report = await runOne(handler, item(pictures('src-1', 'old-model')))
    expect(report.outcome).toMatchObject({ result: { worked: 0 } })
    expect(engine.pictures).toEqual([])
  })
})

describe('SearchTextHandler (AI tools decisions 78 and 81)', () => {
  it("gives the text's numbers", async () => {
    const text = new SearchTextHandler({ engine, logger: new MemoryLogger() })
    const report = await runOne(
      text,
      item({ kind: JobKind.SearchText, model: MODEL.name, text: 'a cat' }),
    )
    expect(report.outcome).toEqual({
      state: JobState.Done,
      result: { kind: JobKind.SearchText, numbers: [0, 1, 0, 0] },
    })
  })

  it('fails when the model fails, or is not the one asked for', async () => {
    const text = new SearchTextHandler({ engine, logger: new MemoryLogger() })
    expect(
      (
        await runOne(
          text,
          item({ kind: JobKind.SearchText, model: 'old-model', text: 'a' }),
        )
      ).outcome,
    ).toMatchObject({ state: JobState.Failed })
    engine.failing = true
    expect(
      (
        await runOne(
          text,
          item({ kind: JobKind.SearchText, model: MODEL.name, text: 'a' }),
        )
      ).outcome,
    ).toEqual({ state: JobState.Failed, error: 'Search by meaning failed.' })
  })
})
