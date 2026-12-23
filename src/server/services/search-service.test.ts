import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { WorkerPool } from '@/features/ai/ai-tools'

import { MemoryCaptionDao } from '../dao/memory/caption-dao.ts'
import { MemoryTextDao } from '../dao/memory/text-dao.ts'
import { MemoryJobDao } from '../dao/memory/job-dao.ts'
import { MemorySearchDao } from '../dao/memory/search-dao.ts'
import { MemorySourceDao } from '../dao/memory/source-dao.ts'
import { MemoryStore } from '../dao/memory/store.ts'
import {
  ConflictError,
  NotFoundError,
  UnavailableError,
  ValidationError,
} from '../errors.ts'
import { MemoryLogger } from '../http/logger.ts'
import { JobKind, JobState, isCounted } from '../jobs/job-types.ts'
import type { JobRecord } from '../jobs/job-types.ts'
import { FixedClock, SequenceIds } from '../testing/fakes.ts'
import { JobService } from './job-service.ts'
import { MAX_MATCHES, MatchedBy, SearchService } from './search-service.ts'
import type { ImageMatch } from '@/features/sources/search-match'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const MODEL = 'model-a'
const DIMENSIONS = 768
const NOW = '2026-12-01T00:00:00.000Z'
const WAIT_MS = 300

/** What the CPU worker does with a search text job in these tests. */
type WorkerMode = 'make' | 'fail' | 'hold'

let store: MemoryStore
let sources: MemorySourceDao
let search: MemorySearchDao
let captions: MemoryCaptionDao
let pictureTexts: MemoryTextDao
let jobDao: MemoryJobDao
let jobs: JobService
let service: SearchService
let logger: MemoryLogger
let mode: WorkerMode
/** The numbers the worker gives each search text. */
let texts: Map<string, Float32Array>
let working: Array<Promise<void>>

/** Unit-length numbers along `axis`, leaning toward `lean` so the score with `axis` alone is `score`. */
function numbers(axis: number, score = 1, lean = axis + 1): Float32Array {
  const values = new Float32Array(DIMENSIONS)
  values[axis] = score
  values[lean] = Math.sqrt(1 - score * score)
  return values
}

async function work(job: JobRecord): Promise<void> {
  if (job.payload.kind !== JobKind.SearchText || mode === 'hold') return
  if (!(await jobDao.claim(job.id, 'worker', NOW))) return
  if (mode === 'fail') {
    await jobDao.finish(
      job.id,
      { state: JobState.Failed, error: 'Search by meaning failed.' },
      [],
      NOW,
    )
    return
  }
  const found = texts.get(job.payload.text) ?? numbers(0)
  await jobDao.finish(
    job.id,
    {
      state: JobState.Done,
      result: { kind: JobKind.SearchText, numbers: [...found] },
    },
    [],
    NOW,
  )
}

async function addPicture(
  id: string,
  fileName: string,
  kept: Float32Array | null | undefined,
  ownerId = 'ann',
  day = 1,
): Promise<void> {
  await sources.insert({
    id,
    ownerId,
    contentHash: `hash-${id}`,
    fileName,
    mediaType: 'image/png',
    bytes: 5,
    width: 4,
    height: 4,
    createdAt: `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`,
  })
  if (kept !== undefined) await search.put(id, MODEL, kept, NOW)
}

function ids({ items }: { items: ImageMatch[] }): string[] {
  return items.map(({ image }) => image.id)
}

beforeEach(() => {
  store = new MemoryStore()
  sources = new MemorySourceDao(store)
  search = new MemorySearchDao(store)
  captions = new MemoryCaptionDao(store)
  pictureTexts = new MemoryTextDao(store)
  jobDao = new MemoryJobDao()
  logger = new MemoryLogger()
  mode = 'make'
  texts = new Map()
  working = []
  jobs = new JobService({
    jobs: jobDao,
    clock: new FixedClock(),
    ids: new SequenceIds('job'),
    maxWaitingPerUser: 1,
    followIntervalMs: 5,
    onQueued: (queued) => {
      for (const job of queued)
        working.push(
          new Promise((resolve) => setTimeout(resolve, 10)).then(() =>
            work(job),
          ),
        )
    },
  })
  service = new SearchService({
    sources,
    search,
    jobs,
    jobDao,
    model: MODEL,
    logger,
    waitMs: WAIT_MS,
  })
})

afterEach(async () => {
  await Promise.all(working)
})

async function queuedJobs(): Promise<JobRecord[]> {
  return [
    ...(await jobDao.listActive({ ownerId: 'ann' })),
    ...(await jobDao.listActive({ ownerId: 'bea' })),
  ]
}

describe('SearchService: working pictures out (AI tools decision 80)', () => {
  it('queues a newly added picture for a CPU worker, without counting it against the person', async () => {
    mode = 'hold'
    await addPicture('src-1', 'cat.png', undefined)
    await service.request(ANN, 'src-1')
    const [queued] = await jobDao.listActive({ ownerId: 'ann' })
    expect(queued).toMatchObject({
      kind: JobKind.SearchPictures,
      pool: WorkerPool.Cpu,
      payload: {
        kind: JobKind.SearchPictures,
        model: MODEL,
        sourceId: 'src-1',
      },
    })
    expect(isCounted(JobKind.SearchPictures)).toBe(false)
    expect(isCounted(JobKind.SearchText)).toBe(false)
  })

  it('queues one job for the whole library of each person with pictures waiting, and none while one is there', async () => {
    mode = 'hold'
    await addPicture('src-1', 'cat.png', undefined)
    await addPicture('src-2', 'dog.png', undefined)
    await addPicture('bea-1', 'bea.png', undefined, 'bea')
    await addPicture('bea-2', 'done.png', numbers(1), 'bea')
    expect(await service.queueWaiting()).toBe(2)
    const queued = await queuedJobs()
    expect(queued.map(({ ownerId, payload }) => [ownerId, payload])).toEqual([
      ['ann', { kind: JobKind.SearchPictures, model: MODEL }],
      ['bea', { kind: JobKind.SearchPictures, model: MODEL }],
    ])
    expect(await service.queueWaiting()).toBe(0)
  })

  it('counts the pictures that cannot be found by meaning yet', async () => {
    await addPicture('src-1', 'cat.png', undefined)
    await addPicture('src-2', 'dog.png', numbers(1))
    await addPicture('src-3', 'broken.png', null)
    expect(await service.waiting(ANN)).toEqual({ waiting: 1 })
  })
})

describe('SearchService: search (AI tools decisions 81 and 82)', () => {
  beforeEach(async () => {
    texts.set('cat', numbers(0))
    await addPicture('cat-photo', 'IMG_0001.jpg', numbers(0, 0.2), 'ann', 1)
    await addPicture('cat-close', 'IMG_0002.jpg', numbers(0, 0.18), 'ann', 2)
    await addPicture('far', 'IMG_0003.jpg', numbers(0, 0.05), 'ann', 3)
    await addPicture('cat-named', 'my cat.png', numbers(0, 0.19), 'ann', 4)
    await addPicture('bea-cat', 'cat.png', numbers(0, 0.2), 'bea', 1)
  })

  it('shows name matches first, then pictures within 0.03 of the best meaning match, closest first, each once', async () => {
    const results = await service.search(ANN, { q: 'cat' })
    expect(ids(results)).toEqual(['cat-named', 'cat-photo', 'cat-close'])
    expect(results.items.map(({ by }) => by)).toEqual([
      MatchedBy.Name,
      MatchedBy.Meaning,
      MatchedBy.Meaning,
    ])
    expect(results.items[1]?.score).toBeCloseTo(0.2, 5)
    expect(results.items[0]?.score).toBeNull()
    expect(results).toMatchObject({ waiting: 0, notice: null })
  })

  it('shows caption matches after name matches and before meaning matches, each picture once (AI tools decision 90)', async () => {
    await captions.putModel(
      'far',
      'florence',
      'A grey Cat asleep on a sofa.',
      NOW,
    )
    await captions.write('cat-named', 'A cat on a mat.', NOW, null)
    await captions.putModel('cat-close', 'florence', null, NOW)
    const results = await service.search(ANN, { q: 'cat asleep' })
    expect(results.items.slice(0, 1)).toEqual([
      expect.objectContaining({ by: MatchedBy.Caption, score: null }),
    ])
    expect(ids(results)[0]).toBe('far')
    const cats = await service.search(ANN, { q: 'cat' })
    expect(ids(cats)).toEqual(['cat-named', 'far', 'cat-photo', 'cat-close'])
    expect(cats.items.map(({ by }) => by)).toEqual([
      MatchedBy.Name,
      MatchedBy.Caption,
      MatchedBy.Meaning,
      MatchedBy.Meaning,
    ])
  })

  it('shows read text matches after caption matches, each picture once (AI tools decision 96)', async () => {
    await captions.write('far', 'A cat on a sign.', NOW, null)
    await pictureTexts.put('cat-close', 'latin', 'CAT CAFÉ\nopen daily', NOW)
    await pictureTexts.put('far', 'latin', 'cat', NOW)
    const results = await service.search(ANN, { q: 'cat café' })
    expect(results.items[0]).toEqual(
      expect.objectContaining({ by: MatchedBy.Text, score: null }),
    )
    expect(ids(results)[0]).toBe('cat-close')
    const cats = await service.search(ANN, { q: 'cat' })
    expect(
      cats.items.slice(0, 3).map(({ image, by }) => [image.id, by]),
    ).toEqual([
      ['cat-named', MatchedBy.Name],
      ['far', MatchedBy.Caption],
      ['cat-close', MatchedBy.Text],
    ])
  })

  it("never finds another person's pictures", async () => {
    await captions.putModel('bea-cat', 'florence', 'A dog.', NOW)
    expect(ids(await service.search(ANN, { q: 'dog' }))).not.toContain(
      'bea-cat',
    )
    const results = await service.search(BEA, { q: 'cat' })
    expect(ids(results)).toEqual(['bea-cat'])
  })

  it('shows the closest few for a search with no real match', async () => {
    texts.set('castle', numbers(5, 1, 6))
    const results = await service.search(ANN, { q: 'castle' })
    expect(results.items.length).toBeGreaterThan(0)
    expect(results.items.every(({ by }) => by === MatchedBy.Meaning)).toBe(true)
  })

  it('shows at most 50 meaning matches', async () => {
    for (let index = 0; index < MAX_MATCHES + 5; index += 1)
      await addPicture(
        `many-${index}`,
        `IMG_${index}.jpg`,
        numbers(0, 0.2),
        'ann',
        5,
      )
    const { items, total } = await service.search(ANN, {
      q: 'cat',
      limit: 100,
    })
    const meaning = items.filter(({ by }) => by === MatchedBy.Meaning)
    expect(meaning).toHaveLength(MAX_MATCHES)
    expect(total).toBe(items.length)
  })

  it('works the text out once and keeps its numbers for the next search', async () => {
    await service.search(ANN, { q: 'cat' })
    await service.search(ANN, { q: ' cat ' })
    const textJobs = (await jobDao.list('ann', {})).filter(
      ({ kind }) => kind === JobKind.SearchText,
    )
    expect(textJobs).toHaveLength(1)
  })

  it('finds by name only, with no model run, while no picture is worked out', async () => {
    await addPicture('only', 'cat.png', undefined, 'cara')
    const results = await service.search(
      { userId: 'cara', name: 'Cara' },
      { q: 'cat' },
    )
    expect(ids(results)).toEqual(['only'])
    expect(results.waiting).toBe(1)
    expect(await jobDao.list('cara', {})).toEqual([])
  })

  it('says why meaning matches are missing when the text could not be worked out', async () => {
    mode = 'fail'
    const failed = await service.search(ANN, { q: 'cat' })
    expect(ids(failed)).toEqual(['cat-named'])
    expect(failed.notice).toBe('Search by meaning failed.')
    mode = 'hold'
    const waited = await service.search(ANN, { q: 'kitten' })
    expect(waited.notice).toBe(
      'Search by meaning is not ready yet. Try again in a moment.',
    )
    const [held] = (await jobDao.list('ann', {})).filter(
      ({ payload }) =>
        payload.kind === JobKind.SearchText && payload.text === 'kitten',
    )
    expect(held?.state).toBe(JobState.Cancelled)
  })

  it('refuses an empty search or one over 200 characters', async () => {
    await expect(service.search(ANN, { q: '   ' })).rejects.toThrow(
      ValidationError,
    )
    await expect(service.search(ANN, { q: 'a'.repeat(201) })).rejects.toThrow(
      ValidationError,
    )
  })
})

describe('SearchService: pages and what a request chose', () => {
  beforeEach(async () => {
    texts.set('cat', numbers(0))
    await addPicture('a', 'cat 10.png', numbers(1), 'ann', 1)
    await addPicture('b', 'cat 2.png', numbers(2), 'ann', 2)
    await addPicture('c', 'dog.png', numbers(0, 0.9), 'ann', 3)
    await addPicture('d', 'cat 3.png', numbers(3), 'ann', 4)
    await addPicture('bea-cat', 'cat.png', numbers(0), 'bea', 1)
  })

  it('sorts the name matches as asked and gives them a page at a time, the meaning matches last', async () => {
    const asked = { q: 'cat', sort: 'name', limit: 2 }
    const first = await service.search(ANN, asked)
    expect(ids(first)).toEqual(['b', 'd'])
    expect(first).toMatchObject({ total: 4, previous: null })
    const second = await service.search(ANN, { ...asked, after: first.next })
    expect(ids(second)).toEqual(['a', 'c'])
    expect(second.next).toBeNull()
    expect(
      ids(await service.search(ANN, { ...asked, before: second.previous })),
    ).toEqual(['b', 'd'])
  })

  it('goes on from where a deleted picture was', async () => {
    const asked = { q: 'cat', sort: 'name', limit: 2 }
    const { next } = await service.search(ANN, asked)
    await sources.delete('d')
    expect(ids(await service.search(ANN, { ...asked, after: next }))).toEqual([
      'a',
      'c',
    ])
  })

  it('refuses a cursor of another search', async () => {
    const { next } = await service.search(ANN, { q: 'cat', limit: 1 })
    await expect(
      service.search(ANN, { q: 'dog', limit: 1, after: next }),
    ).rejects.toThrow(ValidationError)
  })

  it('takes the images named, all the search finds, or the whole library, without those left out', async () => {
    expect(await service.chosen(ANN, { ids: ['a', 'b', 'a'] })).toEqual([
      'a',
      'b',
    ])
    const all = { all: true, sort: 'oldest', except: ['b'] } as const
    const chosen = { ...all, except: [...all.except] }
    expect(await service.chosen(ANN, chosen)).toEqual(['a', 'c', 'd'])
    expect(await service.chosen(ANN, { ...chosen, q: 'cat' })).toEqual([
      'a',
      'd',
      'c',
    ])
  })

  it('refuses all of a search that no longer finds as many as the person saw', async () => {
    const all = { all: true, sort: 'oldest', except: ['b'] } as const
    const seen = { ...all, except: [...all.except] }
    expect(await service.chosen(ANN, { ...seen, count: 3 })).toHaveLength(3)
    await expect(
      service.chosen(ANN, { ...seen, count: 2 }),
    ).rejects.toMatchObject({ code: 'selection_changed', field: 'count' })
  })
})

describe('SearchService: More like this (AI tools decision 83)', () => {
  beforeEach(async () => {
    await addPicture('start', 'a.png', numbers(0))
    await addPicture('near', 'b.png', numbers(0, 0.9))
    await addPicture('far', 'c.png', numbers(0, 0.1))
    await addPicture('waiting', 'd.png', undefined)
    await addPicture('broken', 'e.png', null)
    await addPicture('bea-near', 'f.png', numbers(0, 0.95), 'bea')
  })

  it("ranks the person's other pictures by how close they are to this one, with no model run", async () => {
    const results = await service.similar(ANN, 'start')
    expect(ids(results)).toEqual(['near', 'far'])
    expect(results.items[0]?.score).toBeCloseTo(0.9, 5)
    expect(results.waiting).toBe(1)
    expect(await jobDao.list('ann', {})).toEqual([])
  })

  it("refuses another person's picture, one still waiting, and one that could not be read", async () => {
    await expect(service.similar(BEA, 'start')).rejects.toThrow(NotFoundError)
    await expect(service.similar(ANN, 'waiting')).rejects.toThrow(
      UnavailableError,
    )
    await expect(service.similar(ANN, 'broken')).rejects.toThrow(ConflictError)
  })
})
