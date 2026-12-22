import type { CaptionEngine } from '../../ai/caption-engine.ts'
import { UnreadablePictureError } from '../../ai/picture-input.ts'
import type { CaptionDao } from '../../dao/caption-dao.ts'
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
import { workWaitingPictures } from './waiting-pictures.ts'

export type CaptionPicturesHandlerDependencies = {
  sources: SourceDao
  sourceStore: SourceStore
  captions: CaptionDao
  engine: CaptionEngine
  changes: ChangePublisher
  clock: Clock
  logger: Logger
}

function worked(count: number): JobReport {
  return {
    outcome: {
      state: JobState.Done,
      result: { kind: JobKind.CaptionPictures, worked: count },
    },
  }
}

/**
 * Writes the captions of library pictures on a CPU worker (AI tools
 * decisions 86 and 88): of one newly added picture, or of every picture of
 * the owner still waiting, oldest first. A picture the model cannot read, or
 * finds nothing in, is remembered as having no caption; a model that fails
 * fails the job, so the pictures wait for the next try. A picture that has a
 * caption, a person's above all, is never captioned again (decision 89).
 * Cancelling stops between pictures.
 */
export class CaptionPicturesHandler implements JobHandler {
  readonly #deps: CaptionPicturesHandlerDependencies

  constructor(deps: CaptionPicturesHandlerDependencies) {
    this.#deps = deps
  }

  run(items: ReadonlyArray<JobItem>): Promise<ReadonlyArray<JobReport>> {
    return runEach(
      items,
      async ({ job, context }) => {
        const { payload } = job
        if (payload.kind !== JobKind.CaptionPictures)
          throw new WrongJobKindError(job)
        if (payload.model !== this.#deps.engine.model.name) return worked(0)
        const count =
          payload.sourceId === undefined
            ? await this.#library(job.ownerId, context)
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
    const done = await this.#work(ownerId, sourceId, context)
    context.setProgress(1)
    return done ? 1 : 0
  }

  #library(ownerId: string, context: JobContext): Promise<number> {
    const { captions, clock } = this.#deps
    return workWaitingPictures(
      {
        countWaiting: () => captions.countWaiting(ownerId),
        waiting: (limit) => captions.waiting(ownerId, limit),
        work: (sourceId) => this.#work(ownerId, sourceId, context),
        tell: () => this.#tell(ownerId),
      },
      context,
      clock,
    )
  }

  /** Writes and keeps one picture's caption; false when there was nothing to do. */
  async #work(
    ownerId: string,
    sourceId: string,
    context: JobContext,
  ): Promise<boolean> {
    if (context.signal.aborted) throw new JobCancelledError()
    const { sources, sourceStore, captions, engine, clock } = this.#deps
    const source = await sources.findById(sourceId)
    if (source === null || source.ownerId !== ownerId) return false
    if ((await captions.find(sourceId)) !== null) return false
    let text: string | null
    try {
      const written = await engine.caption(
        await sourceStore.pathOf(source.contentHash),
      )
      text = written === '' ? null : written
    } catch (error) {
      if (!(error instanceof UnreadablePictureError)) throw error
      this.#deps.logger.error('A picture could not be read for its caption', {
        sourceId,
        detail:
          error.cause instanceof Error ? error.cause.message : error.message,
      })
      text = null
    }
    return captions.putModel(sourceId, engine.model.name, text, isoNow(clock))
  }

  #tell(ownerId: string): void {
    this.#deps.changes.publish(ownerId, { type: 'captions.changed' })
  }
}
