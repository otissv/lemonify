import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiEngineError } from '../../ai/ai-engine.ts'
import { UnreadablePictureError } from '../../ai/picture-input.ts'
import type { TextReadingEngine } from '../../ai/text-reading-engine.ts'
import { job as jobRecord } from '../../dao/contract/job-dao.contract.ts'
import { MemorySourceDao } from '../../dao/memory/source-dao.ts'
import { MemoryStore } from '../../dao/memory/store.ts'
import { MemoryTextDao } from '../../dao/memory/text-dao.ts'
import { MemoryLogger } from '../../http/logger.ts'
import {
  FixedClock,
  MemorySourceStore,
  RecordingPublisher,
} from '../../testing/fakes.ts'
import type { JobItem, JobReport } from '../job-handler.ts'
import { JobKind, JobState } from '../job-types.ts'
import type { JobPayload } from '../job-types.ts'
import { ReadTextHandler } from './text-handlers.ts'

const LATIN = 'latin'
const ENGLISH = 'english'

/** Reads each picture file as its name and script, finds nothing in those it was told, and fails as it was told. */
class FakeTextEngine implements TextReadingEngine {
  readonly pictures: Array<[string, string]> = []
  readonly unreadable = new Set<string>()
  readonly empty = new Set<string>()
  failing = false
  beforePicture: () => void = () => {}

  async read(file: string, script: string): Promise<string> {
    this.beforePicture()
    if (this.failing)
      throw new AiEngineError('Reading the text in a picture failed.')
    if (this.unreadable.has(file)) throw new UnreadablePictureError()
    this.pictures.push([file, script])
    return this.empty.has(file) ? '' : `${script}: ${file}`
  }

  async close(): Promise<void> {}
}

let sources: MemorySourceDao
let texts: MemoryTextDao
let engine: FakeTextEngine
let changes: RecordingPublisher
let logger: MemoryLogger
let handler: ReadTextHandler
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
  const store = new MemoryStore()
  sources = new MemorySourceDao(store)
  texts = new MemoryTextDao(store)
  engine = new FakeTextEngine()
  changes = new RecordingPublisher()
  logger = new MemoryLogger()
  progress = []
  controller = new AbortController()
  handler = new ReadTextHandler({
    sources,
    sourceStore: new MemorySourceStore(),
    texts,
    engine,
    defaultScript: LATIN,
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

function reading(sourceId?: string, script = LATIN): JobPayload {
  return sourceId === undefined
    ? { kind: JobKind.ReadText, script }
    : { kind: JobKind.ReadText, script, sourceId }
}

describe('ReadTextHandler (AI tools decisions 94 and 95)', () => {
  it("reads a new picture's stored file with the script, keeps the text and tells the owner's tabs", async () => {
    const report = await runOne(item(reading('src-2')))
    expect(report.outcome).toEqual({
      state: JobState.Done,
      result: { kind: JobKind.ReadText, worked: 1 },
    })
    expect(engine.pictures).toEqual([['memory://hash-src-2', LATIN]])
    expect(await texts.find('src-2')).toMatchObject({
      script: LATIN,
      text: 'latin: memory://hash-src-2',
    })
    expect(changes.eventsFor('ann')).toEqual([{ type: 'texts.changed' }])
  })

  it('never reads a picture again with the same script', async () => {
    await texts.put('src-2', LATIN, 'Kept', '2026-12-01T00:00:00.000Z')
    const report = await runOne(item(reading('src-2')))
    expect(report.outcome).toMatchObject({ result: { worked: 0 } })
    expect(engine.pictures).toEqual([])
    expect(changes.sent).toEqual([])
  })

  it("leaves a picture that is gone or is someone else's", async () => {
    expect((await runOne(item(reading('gone')))).outcome).toMatchObject({
      result: { worked: 0 },
    })
    expect((await runOne(item(reading('bea-1')))).outcome).toMatchObject({
      result: { worked: 0 },
    })
    expect(await texts.find('bea-1')).toBeNull()
  })

  it("reads every picture of the owner not yet read with their script, oldest first, and no one else's", async () => {
    await texts.put('src-2', LATIN, 'Two', '')
    const report = await runOne(item(reading()))
    expect(report.outcome).toMatchObject({ result: { worked: 2 } })
    expect(engine.pictures).toEqual([
      ['memory://hash-src-1', LATIN],
      ['memory://hash-src-3', LATIN],
    ])
    expect(progress.at(-1)).toBe(1)
    expect(await texts.countWaiting('ann', LATIN)).toBe(0)
    expect(await texts.countWaiting('bea', LATIN)).toBe(1)
  })

  it("reads the library again with the person's new script, replacing the old text", async () => {
    await texts.put('src-1', LATIN, 'Old', '')
    await texts.setScript('ann', { script: ENGLISH, updatedAt: '' }, null)
    const report = await runOne(item(reading(undefined, ENGLISH)))
    expect(report.outcome).toMatchObject({ result: { worked: 3 } })
    expect(await texts.find('src-1')).toMatchObject({
      script: ENGLISH,
      text: 'english: memory://hash-src-1',
    })
  })

  it("does nothing for a script that is no longer the person's", async () => {
    await texts.setScript('ann', { script: ENGLISH, updatedAt: '' }, null)
    expect((await runOne(item(reading()))).outcome).toMatchObject({
      result: { worked: 0 },
    })
    expect((await runOne(item(reading('src-1')))).outcome).toMatchObject({
      result: { worked: 0 },
    })
    expect(engine.pictures).toEqual([])
  })

  it('keeps empty text for a picture it cannot read or finds no text in, and goes on with the rest', async () => {
    engine.unreadable.add('memory://hash-src-1')
    engine.empty.add('memory://hash-src-3')
    const report = await runOne(item(reading()))
    expect(report.outcome).toMatchObject({ result: { worked: 3 } })
    expect(await texts.find('src-1')).toMatchObject({ script: LATIN, text: '' })
    expect(await texts.find('src-3')).toMatchObject({ script: LATIN, text: '' })
    expect(await texts.countWaiting('ann', LATIN)).toBe(0)
    expect(
      logger.lines.some(({ message }) => /could not be read/.test(message)),
    ).toBe(true)
  })

  it('fails without keeping anything when the models fail, so the pictures wait for the next try', async () => {
    engine.failing = true
    const report = await runOne(item(reading()))
    expect(report.outcome).toEqual({
      state: JobState.Failed,
      error: 'Reading the text in a picture failed.',
    })
    expect(await texts.countWaiting('ann', LATIN)).toBe(3)
  })

  it('stops between pictures when cancelled, keeping the text it was reading', async () => {
    engine.beforePicture = () => {
      if (engine.pictures.length === 1) controller.abort()
    }
    const report = await runOne(item(reading()))
    expect(report.outcome).toEqual({ state: JobState.Cancelled })
    expect(await texts.waiting('ann', LATIN, 10)).toEqual(['src-3'])
  })
})
