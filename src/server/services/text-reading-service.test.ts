import { beforeEach, describe, expect, it } from 'vitest'

import { WorkerPool } from '@/features/ai/ai-tools'
import { PictureTextState } from '@/features/sources/picture-text'
import type { TextScriptChange } from '@/features/sources/picture-text'

import { MemoryJobDao } from '../dao/memory/job-dao.ts'
import { MemorySourceDao } from '../dao/memory/source-dao.ts'
import { MemoryStore } from '../dao/memory/store.ts'
import { MemoryTextDao } from '../dao/memory/text-dao.ts'
import { NotFoundError, ValidationError } from '../errors.ts'
import { MemoryLogger } from '../http/logger.ts'
import { JobKind, isCounted } from '../jobs/job-types.ts'
import {
  FixedClock,
  RecordingPublisher,
  SequenceIds,
} from '../testing/fakes.ts'
import { JobService } from './job-service.ts'
import { TextReadingService } from './text-reading-service.ts'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const NOW = '2026-12-01T00:00:00.000Z'
const SCRIPTS = [
  { id: 'latin', name: 'Latin', languages: 'English, French' },
  { id: 'greek', name: 'Greek', languages: 'Greek' },
]

let sources: MemorySourceDao
let texts: MemoryTextDao
let jobDao: MemoryJobDao
let changes: RecordingPublisher
let logger: MemoryLogger
let service: TextReadingService

async function addPicture(id: string, ownerId = 'ann'): Promise<void> {
  await sources.insert({
    id,
    ownerId,
    contentHash: `hash-${id}`,
    fileName: `${id}.png`,
    mediaType: 'image/png',
    bytes: 5,
    width: 4,
    height: 4,
    createdAt: NOW,
  })
}

function serviceWith(jobs: JobService): TextReadingService {
  return new TextReadingService({
    sources,
    texts,
    jobs,
    jobDao,
    scripts: SCRIPTS,
    defaultScript: 'latin',
    changes,
    clock: new FixedClock(),
    logger,
  })
}

beforeEach(async () => {
  const store = new MemoryStore()
  sources = new MemorySourceDao(store)
  texts = new MemoryTextDao(store)
  jobDao = new MemoryJobDao()
  changes = new RecordingPublisher()
  logger = new MemoryLogger()
  service = serviceWith(
    new JobService({
      jobs: jobDao,
      clock: new FixedClock(),
      ids: new SequenceIds('job'),
      maxWaitingPerUser: 1,
      followIntervalMs: 5,
      onQueued: () => {},
    }),
  )
  await addPicture('src-1')
  await addPicture('src-2')
  await addPicture('bea-1', 'bea')
})

async function queuedFor(ownerId: string) {
  const queued = await jobDao.listActive({ ownerId })
  const payloads = []
  for (const { payload } of queued) payloads.push(payload)
  return payloads
}

describe('TextReadingService.request (AI tools decision 95)', () => {
  it("queues a new picture to be read in the person's script on a CPU worker, uncounted", async () => {
    await texts.setScript('ann', { script: 'greek', updatedAt: NOW }, null)
    await service.request(ANN, 'src-1')
    const queued = await jobDao.listActive({ ownerId: 'ann' })
    expect(await queuedFor('ann')).toEqual([
      { kind: JobKind.ReadText, script: 'greek', sourceId: 'src-1' },
    ])
    expect(queued.every(({ pool }) => pool === WorkerPool.Cpu)).toBe(true)
    expect(isCounted(JobKind.ReadText)).toBe(false)
  })

  it('never fails the upload that asked, logging a picture it could not queue', async () => {
    const broken = serviceWith({
      enqueue: async () => {
        throw new Error('The database is down.')
      },
    } as unknown as JobService)
    await expect(broken.request(ANN, 'src-1')).resolves.toBeUndefined()
    expect(logger.lines.at(-1)).toMatchObject({
      level: 'error',
      message: 'A picture could not be queued for its text',
    })
  })
})

describe('TextReadingService.queueWaiting (AI tools decision 95)', () => {
  it("queues one library job in each waiting person's script, and none while one is queued", async () => {
    await texts.setScript('bea', { script: 'greek', updatedAt: NOW }, null)
    expect(await service.queueWaiting()).toBe(2)
    expect(await service.queueWaiting()).toBe(0)
    expect(await queuedFor('ann')).toEqual([
      { kind: JobKind.ReadText, script: 'latin' },
    ])
    expect(await queuedFor('bea')).toEqual([
      { kind: JobKind.ReadText, script: 'greek' },
    ])
  })
})

describe('TextReadingService.text (AI tools decision 96)', () => {
  it('gives the text read in a picture', async () => {
    await texts.put('src-1', 'latin', 'OPEN', NOW)
    expect(await service.text(ANN, 'src-1')).toEqual({
      sourceId: 'src-1',
      state: PictureTextState.Read,
      text: 'OPEN',
    })
  })

  it('says when the picture is waiting or has no text', async () => {
    expect(await service.text(ANN, 'src-1')).toEqual({
      sourceId: 'src-1',
      state: PictureTextState.Waiting,
      text: null,
    })
    await texts.put('src-2', 'latin', '', NOW)
    expect(await service.text(ANN, 'src-2')).toEqual({
      sourceId: 'src-2',
      state: PictureTextState.None,
      text: null,
    })
  })

  it('gives the old text while the picture waits to be read in the new script (decision 93)', async () => {
    await texts.put('src-1', 'latin', 'OPEN', NOW)
    await texts.setScript('ann', { script: 'greek', updatedAt: NOW }, null)
    expect(await service.text(ANN, 'src-1')).toEqual({
      sourceId: 'src-1',
      state: PictureTextState.Waiting,
      text: 'OPEN',
    })
  })

  it("refuses another person's picture and one that does not exist", async () => {
    await expect(service.text(ANN, 'bea-1')).rejects.toBeInstanceOf(
      NotFoundError,
    )
    await expect(service.text(ANN, 'gone')).rejects.toBeInstanceOf(
      NotFoundError,
    )
  })
})

function chosen(
  script: string,
  revision: string | null = null,
): TextScriptChange {
  return { script, revision }
}

describe('TextReadingService scripts (AI tools decision 93)', () => {
  it('reads in the default script until the person chooses another, and lists the scripts', async () => {
    expect(await service.script(ANN)).toEqual({
      script: 'latin',
      updatedAt: null,
      scripts: SCRIPTS,
    })
  })

  it("keeps the person's script, tells their tabs and queues their library to be read again", async () => {
    expect(await service.setScript(ANN, chosen('greek'))).toEqual({
      script: 'greek',
      updatedAt: expect.any(String),
      scripts: SCRIPTS,
    })
    expect(await service.script(ANN)).toMatchObject({ script: 'greek' })
    expect(await service.script(BEA)).toMatchObject({ script: 'latin' })
    expect(changes.eventsFor('ann')).toEqual([{ type: 'texts.changed' }])
    expect(await queuedFor('ann')).toEqual([
      { kind: JobKind.ReadText, script: 'greek' },
    ])
  })

  it("does nothing when the script is already the person's", async () => {
    await service.setScript(ANN, chosen('latin'))
    expect(changes.sent).toEqual([])
    expect(await queuedFor('ann')).toEqual([])
  })

  it('refuses a script that is not listed', async () => {
    await expect(
      service.setScript(ANN, chosen('klingon')),
    ).rejects.toMatchObject({ code: 'invalid_input', field: 'script' })
    await expect(service.setScript(ANN, 'greek')).rejects.toBeInstanceOf(
      ValidationError,
    )
    expect(await service.script(ANN)).toMatchObject({ script: 'latin' })
  })

  it('refuses a choice made before another one', async () => {
    const { updatedAt } = await service.setScript(ANN, chosen('greek'))
    await expect(service.setScript(ANN, chosen('latin'))).rejects.toMatchObject(
      { code: 'out_of_date', field: 'revision' },
    )
    expect(await service.script(ANN)).toMatchObject({ script: 'greek' })
    await service.setScript(ANN, chosen('latin', updatedAt))
    expect(await service.script(ANN)).toMatchObject({ script: 'latin' })
  })
})
