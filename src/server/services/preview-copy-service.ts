import { open } from 'node:fs/promises'
import type { Readable } from 'node:stream'

import { WorkerPool } from '@/features/ai/ai-tools'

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
import { RENDER_MEDIA_TYPE, RenderKind } from '../tools/render-store.ts'
import type { RenderSize, RenderStore } from '../tools/render-store.ts'
import type { JobService, JobView } from './job-service.ts'

/** How long a request for a copy that is not made yet waits for a CPU worker to make it (decision 21 of the browser preview to-do). */
export const PREVIEW_COPY_WAIT_MS = 60_000

const MISSING_SOURCE = 'That image does not exist.'
const MISSING_RESULT = 'That AI result does not exist.'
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
  /** How long `openForSource` and `openForResult` wait for a copy to be made. */
  waitMs: number
}

export type OpenedPreviewCopy = {
  stream: Readable
  mediaType: string
  bytes: number
  /** The size of the image the copy was made from, kept when the copy was made. */
  pictureSize?: RenderSize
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

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

/**
 * The copies of uploaded images and AI results that the browser engines
 * render from (decision 4 of the browser preview to-do): lossless WebP, at
 * most the preview size, made once by a CPU worker and kept in the render
 * cache under the image's content hash or the result's key (decision 20).
 * The web server makes none itself; a copy asked for before it is made, or
 * after the cache let it go, is queued and waited for (decision 21).
 */
export class PreviewCopyService implements PreviewCopyRequests {
  readonly #deps: PreviewCopyServiceDependencies

  constructor(deps: PreviewCopyServiceDependencies) {
    this.#deps = deps
  }

  async request(actor: Actor, image: PreviewCopyImage): Promise<void> {
    try {
      const wanted = await this.#wanted(actor, image)
      if (
        (await this.#deps.renders.find(RenderKind.PreviewCopy, wanted.key)) !==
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

  /** The copy of the User's uploaded image, made first if it is not there; `signal` stops the wait when the browser goes away. */
  async openForSource(
    actor: Actor,
    sourceId: string,
    signal?: AbortSignal,
  ): Promise<OpenedPreviewCopy> {
    const wanted = await this.#wanted(actor, {
      of: PreviewCopyOf.Source,
      sourceId,
    })
    return this.#open(actor, wanted, signal)
  }

  /** The copy of the User's AI result under this key, made first if it is not there. */
  async openForResult(
    actor: Actor,
    key: string,
    signal?: AbortSignal,
  ): Promise<OpenedPreviewCopy> {
    if (!PreviewCopyKeySchema.safeParse(key).success) {
      throw new NotFoundError(MISSING_RESULT)
    }
    const wanted = await this.#wanted(actor, { of: PreviewCopyOf.Result, key })
    return this.#open(actor, wanted, signal)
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

  async #open(
    actor: Actor,
    wanted: Wanted,
    signal: AbortSignal | undefined,
  ): Promise<OpenedPreviewCopy> {
    const stored = await this.#stored(wanted.key)
    if (stored !== undefined) return stored
    const job = await this.#queued(actor, wanted)
    await this.#made(actor, job.id, signal)
    const made = await this.#stored(wanted.key)
    if (made === undefined) throw new UnavailableError(NOT_READY)
    return made
  }

  /**
   * The stored copy, opened at once so the cache freeing it while it is sent
   * cannot cut it short; undefined when it is not there.
   */
  async #stored(key: string): Promise<OpenedPreviewCopy | undefined> {
    const file = await this.#deps.renders.find(RenderKind.PreviewCopy, key)
    if (file === undefined) return undefined
    let handle: Awaited<ReturnType<typeof open>>
    try {
      handle = await open(file, 'r')
    } catch (error) {
      if (isMissing(error)) return undefined
      throw error
    }
    try {
      const { size } = await handle.stat()
      const pictureSize = await this.#deps.renders.size(
        RenderKind.PreviewCopy,
        key,
      )
      return {
        stream: handle.createReadStream(),
        mediaType: RENDER_MEDIA_TYPE,
        bytes: size,
        ...(pictureSize === undefined ? {} : { pictureSize }),
      }
    } catch (error) {
      await handle.close()
      throw error
    }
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
    const timeout = AbortSignal.timeout(this.#deps.waitMs)
    const stop =
      signal === undefined ? timeout : AbortSignal.any([timeout, signal])
    let latest: JobView | undefined
    for await (const views of this.#deps.jobs.follow(actor, [jobId], stop)) {
      latest = views[0] ?? latest
    }
    if (latest?.state === JobState.Done) return
    if (latest === undefined || !isTerminal(latest.state)) {
      throw new UnavailableError(NOT_READY)
    }
    throw new UnavailableError(NOT_MADE)
  }
}
