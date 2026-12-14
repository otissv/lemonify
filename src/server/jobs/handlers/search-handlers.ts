import { UnreadablePictureError } from '../../ai/search-engine.ts'
import type { SearchEngine } from '../../ai/search-engine.ts'
import type { SearchDao } from '../../dao/search-dao.ts'
import type { SourceDao } from '../../dao/source-dao.ts'
import { isoNow } from '../../domain/clock.ts'
import type { Clock } from '../../domain/clock.ts'
import type { Logger } from '../../http/logger.ts'
import type { ChangePublisher } from '../../realtime/change-publisher.ts'
import type { SourceStore } from '../../tools/source-store.ts'
import {
  JobCancelledError,
  WrongJobKindError,
  runEach,
} from '../job-handler.ts'
import type {
  JobContext,
  JobHandler,
  JobItem,
  JobReport,
} from '../job-handler.ts'
import { JobKind, JobState } from '../job-types.ts'
import type { JobPayload } from '../job-types.ts'

/** How many waiting pictures a library job reads at a time. */
const WAITING_BATCH = 100
/** The owner's tabs are told at most this often while a library job works. */
const TELL_EVERY_MS = 1000

type PicturesPayload = Extract<JobPayload, { kind: JobKind.SearchPictures }>

export type SearchPicturesHandlerDependencies = {
  sources: SourceDao
  sourceStore: SourceStore
  search: SearchDao
  engine: SearchEngine
  changes: ChangePublisher
  clock: Clock
  logger: Logger
}

function worked(count: number): JobReport {
  return {
    outcome: {
      state: JobState.Done,
      result: { kind: JobKind.SearchPictures, worked: count },
    },
  }
}

/**
 * Works out search by meaning's numbers of library pictures on a CPU worker
 * (AI tools decisions 78 and 80): of one newly added picture, or of every
 * picture of the owner still waiting, oldest first. A picture the model
 * cannot read is remembered as such and skipped; a model that fails fails
 * the job, so the pictures wait for the next try. Cancelling stops between
 * pictures.
 */
export class SearchPicturesHandler implements JobHandler {
  readonly #deps: SearchPicturesHandlerDependencies

  constructor(deps: SearchPicturesHandlerDependencies) {
    this.#deps = deps
  }

  run(items: ReadonlyArray<JobItem>): Promise<ReadonlyArray<JobReport>> {
    return runEach(
      items,
      async ({ job, context }) => {
        const { payload } = job
        if (payload.kind !== JobKind.SearchPictures)
          throw new WrongJobKindError(job)
        if (payload.model !== this.#deps.engine.model.name) return worked(0)
        const count =
          payload.sourceId === undefined
            ? await this.#library(job.ownerId, payload, context)
            : await this.#one(job.ownerId, payload.sourceId, context)
        if (count > 0) this.#tell(job.ownerId)
        return worked(count)
      },
      this.#deps.logger,
    )
  }

  async #one(
    ownerId: string,
    sourceId: string,
    context: JobContext,
  ): Promise<number> {
    const worked = await this.#work(ownerId, sourceId, context)
    context.setProgress(1)
    return worked ? 1 : 0
  }

  async #library(
    ownerId: string,
    payload: PicturesPayload,
    context: JobContext,
  ): Promise<number> {
    const { search, clock } = this.#deps
    const total = await search.countWaiting(ownerId, payload.model)
    let count = 0
    let toldAt = clock.now().getTime()
    for (;;) {
      const batch = await search.waiting(ownerId, payload.model, WAITING_BATCH)
      let progressed = false
      for (const sourceId of batch) {
        if (await this.#work(ownerId, sourceId, context)) {
          count += 1
          progressed = true
        }
        context.setProgress(total === 0 ? 1 : Math.min(1, count / total))
        if (clock.now().getTime() - toldAt >= TELL_EVERY_MS) {
          this.#tell(ownerId)
          toldAt = clock.now().getTime()
        }
      }
      if (batch.length < WAITING_BATCH || !progressed) break
    }
    context.setProgress(1)
    return count
  }

  /** Works out and keeps one picture's numbers; false when there was nothing to do. */
  async #work(
    ownerId: string,
    sourceId: string,
    context: JobContext,
  ): Promise<boolean> {
    if (context.signal.aborted) throw new JobCancelledError()
    const { sources, sourceStore, search, engine, clock } = this.#deps
    const model = engine.model.name
    const source = await sources.findById(sourceId)
    if (source === null || source.ownerId !== ownerId) return false
    if (await search.has(sourceId, model)) return false
    let numbers: Float32Array | null
    try {
      numbers = await engine.picture(sourceStore.pathOf(source.contentHash))
    } catch (error) {
      if (!(error instanceof UnreadablePictureError)) throw error
      this.#deps.logger.error(
        'A picture could not be read for search by meaning',
        {
          sourceId,
          detail:
            error.cause instanceof Error ? error.cause.message : error.message,
        },
      )
      numbers = null
    }
    return search.put(sourceId, model, numbers, isoNow(clock))
  }

  #tell(ownerId: string): void {
    this.#deps.changes.publish(ownerId, { type: 'search.changed' })
  }
}

export type SearchTextHandlerDependencies = {
  engine: SearchEngine
  logger: Logger
}

/** Works out a search text's numbers on a CPU worker, for the person waiting on the search (AI tools decisions 78 and 81). */
export class SearchTextHandler implements JobHandler {
  readonly #deps: SearchTextHandlerDependencies

  constructor(deps: SearchTextHandlerDependencies) {
    this.#deps = deps
  }

  run(items: ReadonlyArray<JobItem>): Promise<ReadonlyArray<JobReport>> {
    return runEach(
      items,
      async ({ job }) => {
        const { payload } = job
        if (payload.kind !== JobKind.SearchText)
          throw new WrongJobKindError(job)
        const { engine } = this.#deps
        if (payload.model !== engine.model.name)
          throw new Error(
            `The search model ${payload.model} is not the one this server runs.`,
          )
        const numbers = await engine.text(payload.text)
        return {
          outcome: {
            state: JobState.Done,
            result: { kind: JobKind.SearchText, numbers: [...numbers] },
          },
        }
      },
      this.#deps.logger,
    )
  }
}
