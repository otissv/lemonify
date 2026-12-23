import { WorkerPool } from '@/features/ai/ai-tools'
import { filterByQuery } from '@/features/app/sidebar-search'

import type { CaptionDao } from '../dao/caption-dao.ts'
import type { TextDao } from '../dao/text-dao.ts'
import type { JobDao } from '../dao/job-dao.ts'
import type { SearchDao } from '../dao/search-dao.ts'
import type { SourceDao, SourceRecord } from '../dao/source-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { requireOwned } from '../domain/ownership.ts'
import { ConflictError, UnavailableError, ValidationError } from '../errors.ts'
import type { Logger } from '../http/logger.ts'
import {
  JobKind,
  JobState,
  SearchTextSchema,
  isTerminal,
} from '../jobs/job-types.ts'
import type { JobRecord } from '../jobs/job-types.ts'
import type { JobService } from './job-service.ts'
import type { JobView } from '@/features/jobs/job-view'
import type { NewPictureRequests } from './new-picture-requests.ts'
import { MatchedBy } from '@/features/sources/search-match'
import type { LibrarySearchResults } from '@/features/sources/search-match'
import type { SourceSummary } from '@/features/documents/document'

export { MatchedBy }

/** Meaning matches scoring this close to the best one are shown (AI tools decision 82). */
export const MEANING_MARGIN = 0.03
/** The most pictures a search or "More like this" shows (decisions 82 and 83). */
export const MAX_MATCHES = 50
/** How long a search waits for a CPU worker to work out its text (decision 78). */
export const SEARCH_WAIT_MS = 60_000
/** How many search texts' numbers are kept, so a search asked again needs no model run. */
const TEXT_CACHE_SIZE = 200

const MISSING = 'That image does not exist.'
const BAD_TEXT = `Search for 1 to 200 characters.`
const NOT_READY = 'Search by meaning is not ready yet. Try again in a moment.'
const FAILED = 'Search by meaning failed.'
const PICTURE_WAITING =
  'This image is still being prepared for search. Try again in a moment.'
const PICTURE_UNREADABLE =
  'This image could not be read for search, so nothing can be found like it.'

/** A picture found, how, and for a meaning match how close it is: the cosine of the angle between the two sets of numbers. */
export type SearchMatch = {
  source: SourceRecord
  by: MatchedBy
  score: number | null
}

export type SearchResults = {
  /** Name matches first, then caption matches, then read text matches, each newest first, then meaning matches, closest first. */
  matches: SearchMatch[]
  /** How many of the person's pictures are still waiting to be worked out, and so cannot be found by meaning yet. */
  waiting: number
  /** Why meaning matches are missing although pictures are ready, or null. */
  notice: string | null
}

export type SearchServiceDependencies = {
  sources: SourceDao
  search: SearchDao
  /** The pictures' captions, which a search's words are matched against too (AI tools decision 90). */
  captions: CaptionDao
  /** The text read in the pictures, which a search's words are matched against after captions (AI tools decision 96). */
  texts: Pick<TextDao, 'textsOf'>
  jobs: JobService
  jobDao: JobDao
  /** The search model's name; numbers of other models are never compared. */
  model: string
  logger: Logger
  /** How long a search waits for its text to be worked out. */
  waitMs: number
}

/** What the website and the command line show of a search's results. */
export function toSearchView(
  results: SearchResults,
  summary: (source: SourceRecord) => SourceSummary,
): LibrarySearchResults {
  return {
    matches: results.matches.map(({ source, by, score }) => ({
      source: summary(source),
      by,
      score,
    })),
    waiting: results.waiting,
    notice: results.notice,
  }
}

function textOf(raw: string): string {
  const parsed = SearchTextSchema.safeParse(raw)
  if (!parsed.success) throw new ValidationError(BAD_TEXT)
  return parsed.data
}

function byId(sources: ReadonlyArray<SourceRecord>): Map<string, SourceRecord> {
  const found = new Map<string, SourceRecord>()
  for (const source of sources) found.set(source.id, source)
  return found
}

/** Words kept about each picture that a search is matched against, by picture id. */
type PictureWords = { by: MatchedBy; words: ReadonlyMap<string, string> }

/** The pictures whose file name holds every word of `text`, then those whose caption does, then those whose read text does, each picture once (decisions 81, 90 and 96). */
function wordMatches(
  sources: ReadonlyArray<SourceRecord>,
  kept: ReadonlyArray<PictureWords>,
  text: string,
): SearchMatch[] {
  const matches: SearchMatch[] = []
  const found = new Set<string>()
  for (const source of filterByQuery(sources, text, ({ fileName }) => [
    fileName,
  ])) {
    found.add(source.id)
    matches.push({ source, by: MatchedBy.Name, score: null })
  }
  for (const { by, words } of kept) {
    const rest = sources.filter(({ id }) => !found.has(id))
    for (const source of filterByQuery(rest, text, ({ id }) => [
      words.get(id) ?? '',
    ])) {
      found.add(source.id)
      matches.push({ source, by, score: null })
    }
  }
  return matches
}

/**
 * Search by meaning (AI tools decisions 77 to 84). Each library picture is
 * worked out once by a CPU worker, when it is added and for the library
 * already there, and its numbers kept in Postgres with pgvector. A search
 * finds pictures by file name and by meaning, name matches first; its text is
 * worked out by a CPU worker too, as the web server runs no model. "More like
 * this" ranks the library by a picture's own numbers, with no model run.
 */
export class SearchService implements NewPictureRequests {
  readonly #deps: SearchServiceDependencies
  /** Search texts' numbers, the most recently used last. */
  readonly #texts = new Map<string, Float32Array>()

  constructor(deps: SearchServiceDependencies) {
    this.#deps = deps
  }

  async request(actor: Actor, sourceId: string): Promise<void> {
    try {
      await this.#queuePictures(actor.userId, sourceId)
    } catch (error) {
      this.#deps.logger.error('A picture could not be queued for search', {
        userId: actor.userId,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /** Queues one job for each person with pictures still waiting, unless one is queued or running already; how many were queued. Run at startup and daily. */
  async queueWaiting(): Promise<number> {
    const { search, jobDao, model } = this.#deps
    let queued = 0
    for (const ownerId of await search.ownersWaiting(model)) {
      const active = await jobDao.listActive({
        ownerId,
        kinds: [JobKind.SearchPictures],
      })
      const working = active.some(
        ({ payload }) =>
          payload.kind === JobKind.SearchPictures &&
          payload.sourceId === undefined,
      )
      if (working) continue
      await this.#queuePictures(ownerId)
      queued += 1
    }
    return queued
  }

  /** How many of the person's pictures cannot be found by meaning yet. */
  waiting(actor: Actor): Promise<number> {
    return this.#deps.search.countWaiting(actor.userId, this.#deps.model)
  }

  /** The person's pictures whose file name holds every word of `text`, then those whose caption does, then those whose read text does, then those close to it in meaning (decisions 81, 82, 90 and 96). */
  async search(
    actor: Actor,
    raw: string,
    signal?: AbortSignal,
  ): Promise<SearchResults> {
    const text = textOf(raw)
    const { sources, search, captions, texts, model } = this.#deps
    const library = await sources.listByOwner(actor.userId)
    const named = wordMatches(
      library,
      [
        { by: MatchedBy.Caption, words: await captions.textsOf(actor.userId) },
        { by: MatchedBy.Text, words: await texts.textsOf(actor.userId) },
      ],
      text,
    )
    const waiting = await search.countWaiting(actor.userId, model)
    if (waiting >= library.length)
      return { matches: named, waiting, notice: null }
    let numbers: Float32Array
    try {
      numbers = await this.#textNumbers(actor, text, signal)
    } catch (error) {
      if (!(error instanceof UnavailableError)) throw error
      return { matches: named, waiting, notice: error.message }
    }
    const nearest = await search.nearest(
      actor.userId,
      model,
      numbers,
      MAX_MATCHES,
    )
    const best = nearest[0]?.score ?? 0
    const shown = new Set(named.map(({ source }) => source.id))
    const known = byId(library)
    const matches = [...named]
    for (const { sourceId, score } of nearest) {
      const source = known.get(sourceId)
      if (
        source === undefined ||
        shown.has(sourceId) ||
        score < best - MEANING_MARGIN
      )
        continue
      matches.push({ source, by: MatchedBy.Meaning, score })
    }
    return { matches, waiting, notice: null }
  }

  /** The person's other pictures, closest to this one first, at most `MAX_MATCHES` (decision 83). */
  async similar(actor: Actor, sourceId: string): Promise<SearchResults> {
    const { sources, search, model } = this.#deps
    requireOwned(actor, await sources.findById(sourceId), MISSING)
    const numbers = await search.numbersOf(sourceId, model)
    if (numbers === null) {
      if (await search.has(sourceId, model))
        throw new ConflictError(PICTURE_UNREADABLE)
      throw new UnavailableError(PICTURE_WAITING)
    }
    const nearest = await search.nearest(
      actor.userId,
      model,
      numbers,
      MAX_MATCHES,
      sourceId,
    )
    const known = byId(await sources.listByOwner(actor.userId))
    const matches: SearchMatch[] = []
    for (const { sourceId: id, score } of nearest) {
      const source = known.get(id)
      if (source !== undefined)
        matches.push({ source, by: MatchedBy.Meaning, score })
    }
    return {
      matches,
      waiting: await search.countWaiting(actor.userId, model),
      notice: null,
    }
  }

  async #queuePictures(ownerId: string, sourceId?: string): Promise<JobRecord> {
    const { jobs, model } = this.#deps
    const [queued] = await jobs.enqueue({ userId: ownerId, name: '' }, [
      {
        kind: JobKind.SearchPictures,
        payload:
          sourceId === undefined
            ? { kind: JobKind.SearchPictures, model }
            : { kind: JobKind.SearchPictures, model, sourceId },
        pool: WorkerPool.Cpu,
        groupKey: `search-pictures:${ownerId}`,
      },
    ])
    if (queued === undefined) throw new Error('A search job was not queued.')
    return queued
  }

  /** The text's numbers: kept from an earlier search, or worked out by a CPU worker and waited for. */
  async #textNumbers(
    actor: Actor,
    text: string,
    signal: AbortSignal | undefined,
  ): Promise<Float32Array> {
    const kept = this.#texts.get(text)
    if (kept !== undefined) {
      this.#texts.delete(text)
      this.#texts.set(text, kept)
      return kept
    }
    const { jobs, model } = this.#deps
    const [job] = await jobs.enqueue(actor, [
      {
        kind: JobKind.SearchText,
        payload: { kind: JobKind.SearchText, model, text },
        pool: WorkerPool.Cpu,
        groupKey: `search-text:${actor.userId}`,
      },
    ])
    if (job === undefined) throw new Error('A search job was not queued.')
    const done = await this.#finished(actor, job.id, signal)
    if (done.result?.kind !== JobKind.SearchText)
      throw new UnavailableError(FAILED)
    const numbers = Float32Array.from(done.result.numbers)
    this.#texts.set(text, numbers)
    const oldest = this.#texts.keys().next()
    if (this.#texts.size > TEXT_CACHE_SIZE && oldest.done !== true)
      this.#texts.delete(oldest.value)
    return numbers
  }

  /** Waits for the job to end, up to `waitMs` or until `signal` aborts; a job still waiting then is cancelled. */
  async #finished(
    actor: Actor,
    jobId: string,
    signal: AbortSignal | undefined,
  ): Promise<JobView> {
    const timeout = AbortSignal.timeout(this.#deps.waitMs)
    const stop =
      signal === undefined ? timeout : AbortSignal.any([timeout, signal])
    let latest: JobView | undefined
    for await (const views of this.#deps.jobs.follow(actor, [jobId], stop)) {
      latest = views[0] ?? latest
    }
    if (latest?.state === JobState.Done) return latest
    if (latest === undefined || !isTerminal(latest.state)) {
      await this.#deps.jobs.cancel(actor, jobId).catch(() => undefined)
      throw new UnavailableError(NOT_READY)
    }
    throw new UnavailableError(FAILED)
  }
}
