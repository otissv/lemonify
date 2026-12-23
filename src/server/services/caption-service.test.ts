import { beforeEach, describe, expect, it } from 'vitest'

import { WorkerPool } from '@/features/ai/ai-tools'
import { CaptionAuthor, CaptionState } from '@/features/sources/caption'
import type { CaptionView } from '@/features/sources/caption'

import { MemoryCaptionDao } from '../dao/memory/caption-dao.ts'
import { MemoryJobDao } from '../dao/memory/job-dao.ts'
import { MemorySourceDao } from '../dao/memory/source-dao.ts'
import { MemoryStore } from '../dao/memory/store.ts'
import { NotFoundError, ValidationError } from '../errors.ts'
import { MemoryLogger } from '../http/logger.ts'
import { JobKind, isCounted } from '../jobs/job-types.ts'
import {
  FixedClock,
  RecordingPublisher,
  SequenceIds,
} from '../testing/fakes.ts'
import { CaptionService } from './caption-service.ts'
import { JobService } from './job-service.ts'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const MODEL = 'model-a'
const NOW = '2026-12-01T00:00:00.000Z'

let store: MemoryStore
let sources: MemorySourceDao
let captions: MemoryCaptionDao
let jobDao: MemoryJobDao
let changes: RecordingPublisher
let logger: MemoryLogger
let service: CaptionService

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

function serviceWith(jobs: JobService): CaptionService {
  return new CaptionService({
    sources,
    captions,
    jobs,
    jobDao,
    model: MODEL,
    changes,
    clock: new FixedClock(),
    logger,
  })
}

beforeEach(async () => {
  store = new MemoryStore()
  sources = new MemorySourceDao(store)
  captions = new MemoryCaptionDao(store)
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

describe('CaptionService.request (AI tools decision 88)', () => {
  it("queues a new picture for its caption on a CPU worker, uncounted, beside the person's own jobs", async () => {
    await service.request(ANN, 'src-1')
    await service.request(ANN, 'src-2')
    const queued = await jobDao.listActive({ ownerId: 'ann' })
    expect(queued.map(({ payload }) => payload)).toEqual([
      { kind: JobKind.CaptionPictures, model: MODEL, sourceId: 'src-1' },
      { kind: JobKind.CaptionPictures, model: MODEL, sourceId: 'src-2' },
    ])
    expect(queued.every(({ pool }) => pool === WorkerPool.Cpu)).toBe(true)
    expect(isCounted(JobKind.CaptionPictures)).toBe(false)
    expect(logger.lines).toEqual([])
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
      message: 'A picture could not be queued for its caption',
    })
  })
})

describe('CaptionService.queueWaiting (AI tools decision 88)', () => {
  it('queues one library job for each person with pictures waiting, and none while one is queued', async () => {
    await captions.putModel('bea-1', MODEL, 'Bea.', NOW)
    expect(await service.queueWaiting()).toBe(1)
    expect(await service.queueWaiting()).toBe(0)
    const queued = await jobDao.listActive({ ownerId: 'ann' })
    expect(queued.map(({ payload }) => payload)).toEqual([
      { kind: JobKind.CaptionPictures, model: MODEL },
    ])
  })
})

describe('CaptionService.caption (AI tools decisions 89 and 90)', () => {
  it("gives a picture's caption and who wrote it", async () => {
    await captions.putModel('src-1', MODEL, 'A bridge.', NOW)
    expect(await service.caption(ANN, 'src-1')).toEqual({
      sourceId: 'src-1',
      state: CaptionState.Written,
      text: 'A bridge.',
      writtenBy: CaptionAuthor.Model,
      revision: null,
    })
  })

  it('says when the picture is still waiting, or has no caption', async () => {
    expect(await service.caption(ANN, 'src-1')).toEqual({
      sourceId: 'src-1',
      state: CaptionState.Waiting,
      text: null,
      writtenBy: null,
      revision: null,
    })
    await captions.putModel('src-2', MODEL, null, NOW)
    expect(await service.caption(ANN, 'src-2')).toEqual({
      sourceId: 'src-2',
      state: CaptionState.None,
      text: null,
      writtenBy: CaptionAuthor.Model,
      revision: null,
    })
  })

  it("refuses another person's picture and one that does not exist", async () => {
    await expect(service.caption(ANN, 'bea-1')).rejects.toBeInstanceOf(
      NotFoundError,
    )
    await expect(service.caption(ANN, 'gone')).rejects.toBeInstanceOf(
      NotFoundError,
    )
  })
})

describe('CaptionService.write (AI tools decision 89)', () => {
  function write(text: string, actor = ANN): Promise<CaptionView> {
    return service.write(actor, 'src-1', { revision: null, text })
  }

  it("keeps the person's caption, trimmed, over the model's and tells their tabs", async () => {
    await captions.putModel('src-1', MODEL, 'A bridge.', NOW)
    expect(await write('  The Golden Gate in fog.  ')).toEqual({
      sourceId: 'src-1',
      state: CaptionState.Written,
      text: 'The Golden Gate in fog.',
      writtenBy: CaptionAuthor.Person,
      revision: expect.any(String),
    })
    expect(changes.eventsFor('ann')).toEqual([{ type: 'captions.changed' }])
    expect(changes.eventsFor('bea')).toEqual([])
  })

  it('writes a caption before the model has got to the picture, which the model then leaves alone', async () => {
    await write('Mine.')
    await captions.putModel('src-1', MODEL, 'The model.', NOW)
    expect((await service.caption(ANN, 'src-1')).text).toBe('Mine.')
  })

  it("refuses an empty or too long caption, and a picture that is not the person's", async () => {
    await expect(write('   ')).rejects.toBeInstanceOf(ValidationError)
    await expect(write('x'.repeat(501))).rejects.toBeInstanceOf(ValidationError)
    await expect(write('Mine.', BEA)).rejects.toBeInstanceOf(NotFoundError)
    expect(await captions.find('src-1')).toBeNull()
    expect(changes.sent).toEqual([])
  })
})
