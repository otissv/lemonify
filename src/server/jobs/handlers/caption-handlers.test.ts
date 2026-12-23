import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { CaptionAuthor } from '@/features/sources/caption'
import { defaultCaptionModel } from '@/lib/ai/caption-catalogue'

import { AiEngineError } from '../../ai/ai-engine.ts'
import type { CaptionEngine } from '../../ai/caption-engine.ts'
import { UnreadablePictureError } from '../../ai/picture-input.ts'
import { job as jobRecord } from '../../dao/contract/job-dao.contract.ts'
import { MemoryCaptionDao } from '../../dao/memory/caption-dao.ts'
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
import { CaptionPicturesHandler } from './caption-handlers.ts'

const MODEL = defaultCaptionModel()

/** Captions each picture file by its name, finds nothing in those it was told, and fails as it was told. */
class FakeCaptionEngine implements CaptionEngine {
  readonly model = MODEL
  readonly pictures: string[] = []
  readonly unreadable = new Set<string>()
  readonly empty = new Set<string>()
  failing = false
  beforePicture: () => void = () => {}

  async caption(file: string): Promise<string> {
    this.beforePicture()
    if (this.failing) throw new AiEngineError('Writing a caption failed.')
    if (this.unreadable.has(file)) throw new UnreadablePictureError()
    this.pictures.push(file)
    return this.empty.has(file) ? '' : `A picture of ${file}.`
  }

  async close(): Promise<void> {}
}

let store: MemoryStore
let sources: MemorySourceDao
let captions: MemoryCaptionDao
let engine: FakeCaptionEngine
let changes: RecordingPublisher
let logger: MemoryLogger
let handler: CaptionPicturesHandler
let progress: number[]
let controller: AbortController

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

beforeEach(async () => {
  store = new MemoryStore()
  sources = new MemorySourceDao(store)
  captions = new MemoryCaptionDao(store)
  engine = new FakeCaptionEngine()
  changes = new RecordingPublisher()
  logger = new MemoryLogger()
  progress = []
  controller = new AbortController()
  handler = new CaptionPicturesHandler({
    sources,
    sourceStore: new MemorySourceStore(),
    captions,
    engine,
    changes,
    clock: new FixedClock(),
    logger,
  })
  for (const [index, id] of ['src-1', 'src-2', 'src-3'].entries())
    await addSource(id, 'ann', index)
  await addSource('bea-1', 'bea', 0)
})

afterEach(() => {
  controller.abort()
})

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

async function runOne(one: JobItem): Promise<JobReport> {
  const [report] = await handler.run([one])
  if (report === undefined) throw new Error('The handler gave no report.')
  return report
}

function pictures(sourceId?: string, model = MODEL.name): JobPayload {
  return sourceId === undefined
    ? { kind: JobKind.CaptionPictures, model }
    : { kind: JobKind.CaptionPictures, model, sourceId }
}

describe('CaptionPicturesHandler (AI tools decisions 86 and 88)', () => {
  it("captions a new picture from its stored file, keeps the caption as the model's and tells the owner's tabs", async () => {
    const report = await runOne(item(pictures('src-2')))
    expect(report.outcome).toEqual({
      state: JobState.Done,
      result: { kind: JobKind.CaptionPictures, worked: 1 },
    })
    expect(engine.pictures).toEqual(['memory://hash-src-2'])
    expect(await captions.find('src-2')).toMatchObject({
      text: 'A picture of memory://hash-src-2.',
      writtenBy: CaptionAuthor.Model,
      model: MODEL.name,
    })
    expect(changes.eventsFor('ann')).toEqual([{ type: 'captions.changed' }])
  })

  it("never captions a picture again, so a person's caption stays", async () => {
    await captions.write('src-2', 'Mine.', '2026-12-01T00:00:00.000Z', null)
    const report = await runOne(item(pictures('src-2')))
    expect(report.outcome).toMatchObject({ result: { worked: 0 } })
    expect(engine.pictures).toEqual([])
    expect((await captions.find('src-2'))?.text).toBe('Mine.')
    expect(changes.sent).toEqual([])
  })

  it("leaves a picture that is gone or is someone else's", async () => {
    expect((await runOne(item(pictures('gone')))).outcome).toMatchObject({
      state: JobState.Done,
      result: { worked: 0 },
    })
    expect((await runOne(item(pictures('bea-1')))).outcome).toMatchObject({
      result: { worked: 0 },
    })
    expect(await captions.find('bea-1')).toBeNull()
  })

  it("captions every picture of the owner still waiting, oldest first, saying how far it is, and no one else's", async () => {
    await captions.putModel('src-2', MODEL.name, 'Two.', '')
    const report = await runOne(item(pictures()))
    expect(report.outcome).toMatchObject({ result: { worked: 2 } })
    expect(engine.pictures).toEqual([
      'memory://hash-src-1',
      'memory://hash-src-3',
    ])
    expect(progress.at(-1)).toBe(1)
    expect(await captions.countWaiting('ann')).toBe(0)
    expect(await captions.countWaiting('bea')).toBe(1)
    expect(changes.eventsFor('ann').at(-1)).toEqual({
      type: 'captions.changed',
    })
  })

  it('remembers a picture the model cannot read, or finds nothing in, and goes on with the rest', async () => {
    engine.unreadable.add('memory://hash-src-1')
    engine.empty.add('memory://hash-src-3')
    const report = await runOne(item(pictures()))
    expect(report.outcome).toMatchObject({ result: { worked: 3 } })
    expect(await captions.find('src-1')).toMatchObject({ text: null })
    expect(await captions.find('src-3')).toMatchObject({ text: null })
    expect((await captions.find('src-2'))?.text).toMatch(/^A picture/)
    expect(await captions.countWaiting('ann')).toBe(0)
    expect(
      logger.lines.some(({ message }) => /could not be read/.test(message)),
    ).toBe(true)
  })

  it('fails without keeping anything when the model itself fails, so the pictures wait for the next try', async () => {
    engine.failing = true
    const report = await runOne(item(pictures()))
    expect(report.outcome).toEqual({
      state: JobState.Failed,
      error: 'Writing a caption failed.',
    })
    expect(await captions.countWaiting('ann')).toBe(3)
  })

  it('stops between pictures when cancelled, keeping the caption it was writing', async () => {
    engine.beforePicture = () => {
      if (engine.pictures.length === 1) controller.abort()
    }
    const report = await runOne(item(pictures()))
    expect(report.outcome).toEqual({ state: JobState.Cancelled })
    expect(engine.pictures).toHaveLength(2)
    expect(await captions.waiting('ann', 10)).toEqual(['src-3'])
  })

  it('does nothing for a model the server no longer uses', async () => {
    const report = await runOne(item(pictures('src-1', 'old-model')))
    expect(report.outcome).toMatchObject({ result: { worked: 0 } })
    expect(engine.pictures).toEqual([])
  })
})
