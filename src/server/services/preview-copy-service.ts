import { WorkerPool } from '@/features/ai/ai-tools'
import type { PyramidInfo } from '@/lib/images/tile-pyramid'

import type { JobDao } from '../dao/job-dao.ts'
import { ResultKind } from '../dao/result-dao.ts'
import type { ResultDao } from '../dao/result-dao.ts'
import type { SourceDao } from '../dao/source-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { requireOwned } from '../domain/ownership.ts'
import { NotFoundError, UnavailableError } from '../errors.ts'
import type { Logger } from '../http/logger.ts'
import {
  JobKind,
  JobState,
  PreviewCopyKeySchema,
  PreviewCopyOf,
  isTerminal,
} from '../jobs/job-types.ts'
import type { JobRecord, PreviewCopyImage } from '../jobs/job-types.ts'
import { RenderKind } from '../tools/render-store.ts'
import type { RenderStore } from '../tools/render-store.ts'
import { StoredPyramids, tileAddressOf } from '../tools/stored-pyramids.ts'
import type { EncodedTile } from '../tools/stored-pyramids.ts'
import type { SmallPicture } from '../tools/small-picture.ts'
import type { JobService } from './job-service.ts'

/** How long a request for a copy that is not made yet waits for a CPU worker to make it (decision 21 of the browser preview to-do). */
export const PREVIEW_COPY_WAIT_MS = 60_000

const MISSING_SOURCE = 'That image does not exist.'
const MISSING_RESULT = 'That AI result does not exist.'
const NO_SUCH_RESULT = 'That result does not exist.'
const NOT_READY = 'The preview copy is not ready yet. Try again.'
const NOT_MADE = 'The preview copy could not be made.'

/** What a service that stores an image calls to have its preview copy made. */
export interface PreviewCopyRequests {
  /** Queues the copy unless it is made or queued already. Never fails what stored the image: a copy that cannot be queued is logged and made when it is first asked for. */
  request(actor: Actor, image: PreviewCopyImage): Promise<void>
}

export type PreviewCopyServiceDependencies = {
  sources: SourceDao
  results: ResultDao
  jobs: JobService
  jobDao: JobDao
  renders: RenderStore
  logger: Logger
  /** How long a request for a copy that is not made yet waits for it. */
  waitMs: number
}

/** An image whose copy is wanted, and the name the copy has in the render cache. */
type Wanted = { image: PreviewCopyImage; key: string }

function sameImage(a: PreviewCopyImage, b: PreviewCopyImage): boolean {
  if (a.of === PreviewCopyOf.Source && b.of === PreviewCopyOf.Source) {
    return a.sourceId === b.sourceId
  }
  if (a.of === PreviewCopyOf.Result && b.of === PreviewCopyOf.Result) {
    return a.key === b.key
  }
  return false
}

/**
 * The copies of uploaded images and AI results that the browser engines
 * render from (decisions 4 and 27 of the browser preview to-do): tile
 * pyramids at full size, made once by a CPU worker and kept in the render
 * cache under the image's content hash or the result's key (decision 20),
 * and served a tile at a time as lossless WebP.
 * The web server makes none itself; a copy asked for before it is made, or
 * after the cache let it go, is queued and waited for (decision 21).
 */
export class PreviewCopyService implements PreviewCopyRequests {
  readonly #deps: PreviewCopyServiceDependencies
  readonly #pyramids: StoredPyramids

  constructor(deps: PreviewCopyServiceDependencies) {
    this.#deps = deps
    this.#pyramids = new StoredPyramids(deps.renders)
  }

  async request(actor: Actor, image: PreviewCopyImage): Promise<void> {
    try {
      const wanted = await this.#wanted(actor, image)
      if (
        (await this.#pyramids.info(RenderKind.PreviewCopy, wanted.key)) !==
        undefined
      ) {
        return
      }
      await this.#queued(actor, wanted)
    } catch (error) {
      this.#deps.logger.error('A preview copy could not be queued', {
        userId: actor.userId,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /** The size of the User's uploaded image as its copy holds it, made first if it is not there; `signal` stops the wait when the browser goes away. */
  async sourceInfo(
    actor: Actor,
    sourceId: string,
    signal?: AbortSignal,
  ): Promise<PyramidInfo> {
    const wanted = await this.#sourceWanted(actor, sourceId)
    return this.#ready(actor, wanted, signal, () =>
      this.#pyramids.info(RenderKind.PreviewCopy, wanted.key),
    )
  }

  /** One tile of the copy of the User's uploaded image, made first if it is not there. */
  async sourceTile(
    actor: Actor,
    sourceId: string,
    tile: string,
    signal?: AbortSignal,
  ): Promise<EncodedTile> {
    const address = tileAddressOf(tile)
    const wanted = await this.#sourceWanted(actor, sourceId)
    return this.#ready(actor, wanted, signal, () =>
      this.#pyramids.tile(RenderKind.PreviewCopy, wanted.key, address),
    )
  }

  /** The size of the User's AI result under this key as its copy holds it, made first if it is not there. */
  async resultInfo(
    actor: Actor,
    key: string,
    signal?: AbortSignal,
  ): Promise<PyramidInfo> {
    const wanted = await this.#resultWanted(actor, key)
    return this.#ready(actor, wanted, signal, () =>
      this.#pyramids.info(RenderKind.PreviewCopy, wanted.key),
    )
  }

  /** One tile of the copy of the User's AI result under this key, made first if it is not there. */
  async resultTile(
    actor: Actor,
    key: string,
    tile: string,
    signal?: AbortSignal,
  ): Promise<EncodedTile> {
    const address = tileAddressOf(tile)
    const wanted = await this.#resultWanted(actor, key)
    return this.#ready(actor, wanted, signal, () =>
      this.#pyramids.tile(RenderKind.PreviewCopy, wanted.key, address),
    )
  }

  /** The whole of the User's uploaded image, small enough to look at. */
  async sourceOverview(
    actor: Actor,
    sourceId: string,
    signal?: AbortSignal,
  ): Promise<SmallPicture> {
    const wanted = await this.#sourceWanted(actor, sourceId)
    return this.#overview(actor, wanted, signal)
  }

  /** The whole of any of the User's Results, small enough to look at: an AI step's, an export or an image of a run. */
  async resultOverview(
    actor: Actor,
    resultId: string,
    signal?: AbortSignal,
  ): Promise<SmallPicture> {
    const { key } = requireOwned(
      actor,
      await this.#deps.results.findById(resultId),
      NO_SUCH_RESULT,
    )
    const image = { of: PreviewCopyOf.Result, key } as const
    return this.#overview(actor, { image, key }, signal)
  }

  #overview(
    actor: Actor,
    wanted: Wanted,
    signal: AbortSignal | undefined,
  ): Promise<SmallPicture> {
    return this.#ready(actor, wanted, signal, () =>
      this.#pyramids.overview(RenderKind.PreviewCopy, wanted.key),
    )
  }

  #sourceWanted(actor: Actor, sourceId: string): Promise<Wanted> {
    return this.#wanted(actor, { of: PreviewCopyOf.Source, sourceId })
  }

  #resultWanted(actor: Actor, key: string): Promise<Wanted> {
    if (!PreviewCopyKeySchema.safeParse(key).success) {
      throw new NotFoundError(MISSING_RESULT)
    }
    return this.#wanted(actor, { of: PreviewCopyOf.Result, key })
  }

  /** Checks the image is the User's and names its copy. */
  async #wanted(actor: Actor, image: PreviewCopyImage): Promise<Wanted> {
    if (image.of === PreviewCopyOf.Source) {
      const source = requireOwned(
        actor,
        await this.#deps.sources.findById(image.sourceId),
        MISSING_SOURCE,
      )
      return { image, key: source.contentHash }
    }
    const result = await this.#deps.results.findByKey(actor.userId, image.key)
    if (result === null || result.kind !== ResultKind.AiStep) {
      throw new NotFoundError(MISSING_RESULT)
    }
    return { image, key: result.key }
  }

  /**
   * What `read` finds of the stored copy; when the copy is not there, it is
   * queued, or the job already making it is found, and waited for.
   */
  async #ready<T>(
    actor: Actor,
    wanted: Wanted,
    signal: AbortSignal | undefined,
    read: () => Promise<T | undefined>,
  ): Promise<T> {
    const stored = await read()
    if (stored !== undefined) return stored
    const job = await this.#queued(actor, wanted)
    await this.#made(actor, job.id, signal)
    const made = await read()
    if (made === undefined) throw new UnavailableError(NOT_READY)
    return made
  }

  /** The User's job already making this copy, or a new one. */
  async #queued(actor: Actor, wanted: Wanted): Promise<JobRecord> {
    const active = await this.#deps.jobDao.listActive({
      ownerId: actor.userId,
      kinds: [JobKind.PreviewCopy],
    })
    const making = active.find(
      ({ payload }) =>
        payload.kind === JobKind.PreviewCopy &&
        sameImage(payload.image, wanted.image),
    )
    if (making !== undefined) return making
    const [queued] = await this.#deps.jobs.enqueue(actor, [
      {
        kind: JobKind.PreviewCopy,
        payload: { kind: JobKind.PreviewCopy, image: wanted.image },
        pool: WorkerPool.Cpu,
        groupKey: `preview-copies:${actor.userId}`,
      },
    ])
    if (queued === undefined)
      throw new Error('A preview copy job was not queued.')
    return queued
  }

  /** Waits for the job to end, up to `waitMs` or until `signal` aborts. */
  async #made(
    actor: Actor,
    jobId: string,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    const { state } = await this.#deps.jobs.waitUpTo(
      actor,
      jobId,
      this.#deps.waitMs,
      signal,
    )
    if (state === JobState.Done) return
    if (!isTerminal(state)) {
      throw new UnavailableError(NOT_READY)
    }
    throw new UnavailableError(NOT_MADE)
  }
}
