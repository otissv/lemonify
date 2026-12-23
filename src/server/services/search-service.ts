import type { z } from 'zod'

import { WorkerPool } from '@/features/ai/ai-tools'
import { imageSearchQuerySchema } from '@/features/sources/image-requests'
import type {
  ImageSearchQuery,
  imageSelectionSchema,
} from '@/features/sources/image-requests'

import type { JobDao } from '../dao/job-dao.ts'
import type { SearchDao } from '../dao/search-dao.ts'
import type { SourceDao } from '../dao/source-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { requireOwned } from '../domain/ownership.ts'
import { ConflictError, UnavailableError } from '../errors.ts'
import type { Logger } from '../http/logger.ts'
import { JobKind, JobState, isTerminal } from '../jobs/job-types.ts'
import type { JobRecord } from '../jobs/job-types.ts'
import type { JobService } from './job-service.ts'
import type { JobView } from '@/features/jobs/job-view'
import type { NewPictureRequests } from './new-picture-requests.ts'
import { MatchedBy } from '@/features/sources/search-match'
import type {
  ImageMatch,
  ImageSearchPage,
  SearchWaiting,
  SimilarImages,
} from '@/features/sources/search-match'
import { pageOfWhole } from '../lists/page.ts'
import { checkedInput } from './checked-input.ts'
import { toSourceSummary } from './source-summary.ts'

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
const BAD_SEARCH = 'That is not a way to search images.'
const NOT_READY = 'Search by meaning is not ready yet. Try again in a moment.'
const FAILED = 'Search by meaning failed.'
const SELECTION_CHANGED =
  'There are not as many images as when you chose them all. Look at them again, then choose.'
const PICTURE_WAITING =
  'This image is still being prepared for search. Try again in a moment.'
const PICTURE_UNREADABLE =
  'This image could not be read for search, so nothing can be found like it.'

/** A picture found, how, and for a meaning match how close it is: the cosine of the angle between the two sets of numbers. */
type Found = { id: string; by: MatchedBy; score: number | null }

type FoundAll = {
  /** Name matches first, then caption matches, then read text matches, each in the order asked for, then meaning matches, closest first. */
  matches: Found[]
  /** How many of the person's pictures are still waiting to be worked out, and so cannot be found by meaning yet. */
  waiting: number
  /** Why meaning matches are missing although pictures are ready, or null. */
  notice: string | null
}

export type SearchServiceDependencies = {
  sources: SourceDao
  search: SearchDao
  jobs: JobService
  jobDao: JobDao
  /** The search model's name; numbers of other models are never compared. */
  model: string
  logger: Logger
  /** How long a search waits for its text to be worked out. */
  waitMs: number
}

function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter(Boolean)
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
  async waiting(actor: Actor): Promise<SearchWaiting> {
    return { waiting: await this.#countWaiting(actor) }
  }

  /**
   * A page of what a search finds: the person's pictures whose file name holds
   * every word of `q`, then those whose caption does, then those whose read
   * text does, then those close to it in meaning (decisions 81, 82, 90 and 96).
   * `input` is what the search takes, still to be checked.
   */
  async search(
    actor: Actor,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<ImageSearchPage> {
    const query = checkedInput(imageSearchQuerySchema, input, BAD_SEARCH)
    const { matches, ...said } = await this.#found(actor, query, signal)
    const page = await pageOfWhole(query, matches, ({ id }) => id)
    return {
      ...page,
      items: await this.#described(actor, page.items),
      total: matches.length,
      ...said,
    }
  }

  /** The person's other pictures, closest to this one first, at most `MAX_MATCHES` (decision 83). */
  async similar(actor: Actor, sourceId: string): Promise<SimilarImages> {
    const { sources, search, model } = this.#deps
    requireOwned(actor, await sources.findById(sourceId), MISSING)
    const numbers = await search.numbersOf(sourceId, model)
    if (numbers === null) {
      if (await search.has(sourceId, model))
        throw new ConflictError(PICTURE_UNREADABLE)
      throw new UnavailableError(PICTURE_WAITING)
    }
    const matches = await this.#nearest(actor, numbers, sourceId)
    return {
      items: await this.#described(actor, matches),
      waiting: await this.#countWaiting(actor),
    }
  }

  /** The ids of the images a request chose, each once: those it names, or all that its search finds now but for those it takes out. Those it names may not be there, or may be someone else's. */
  async chosen(
    actor: Actor,
    selection: z.output<typeof imageSelectionSchema>,
    signal?: AbortSignal,
  ): Promise<string[]> {
    if ('ids' in selection) return [...new Set(selection.ids)]
    const { q, sort, except, count } = selection
    const { matches } =
      q === undefined
        ? {
            matches: await this.#deps.sources.matching(actor.userId, [], sort),
          }
        : await this.#found(actor, { q, sort, meaning: true }, signal)
    const left = new Set(except)
    const ids: string[] = []
    for (const { id } of matches) if (!left.has(id)) ids.push(id)
    if (count !== undefined && count !== ids.length) {
      throw new ConflictError(SELECTION_CHANGED, {
        code: 'selection_changed',
        field: 'count',
      })
    }
    return ids
  }

  async #found(
    actor: Actor,
    { q, sort, meaning }: Pick<ImageSearchQuery, 'q' | 'sort' | 'meaning'>,
    signal: AbortSignal | undefined,
  ): Promise<FoundAll> {
    const { sources } = this.#deps
    const byWords = await sources.matching(actor.userId, wordsOf(q), sort)
    const matches: Found[] = byWords.map((match) => ({ ...match, score: null }))
    const waiting = await this.#countWaiting(actor)
    if (!meaning || waiting >= (await sources.countByOwner(actor.userId)))
      return { matches, waiting, notice: null }
    let numbers: Float32Array
    try {
      numbers = await this.#textNumbers(actor, q, signal)
    } catch (error) {
      if (!(error instanceof UnavailableError)) throw error
      return { matches, waiting, notice: error.message }
    }
    const nearest = await this.#nearest(actor, numbers)
    const best = nearest[0]?.score ?? 0
    const named = new Set(byWords.map(({ id }) => id))
    for (const match of nearest) {
      if (named.has(match.id) || match.score < best - MEANING_MARGIN) continue
      matches.push(match)
    }
    return { matches, waiting, notice: null }
  }

  async #nearest(
    actor: Actor,
    numbers: Float32Array,
    except?: string,
  ): Promise<Array<Found & { score: number }>> {
    const { search, model } = this.#deps
    const nearest = await search.nearest(
      actor.userId,
      model,
      numbers,
      MAX_MATCHES,
      except,
    )
    return nearest.map(({ sourceId, score }) => ({
      id: sourceId,
      by: MatchedBy.Meaning,
      score,
    }))
  }

  /** The matches with their images; one deleted since is left out. */
  async #described(
    actor: Actor,
    matches: ReadonlyArray<Found>,
  ): Promise<ImageMatch[]> {
    const records = await this.#deps.sources.findMany(
      actor.userId,
      matches.map(({ id }) => id),
    )
    const known = new Map(records.map((record) => [record.id, record]))
    const described: ImageMatch[] = []
    for (const { id, by, score } of matches) {
      const record = known.get(id)
      if (record === undefined) continue
      described.push({ image: toSourceSummary(record), by, score })
    }
    return described
  }

  #countWaiting(actor: Actor): Promise<number> {
    return this.#deps.search.countWaiting(actor.userId, this.#deps.model)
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
