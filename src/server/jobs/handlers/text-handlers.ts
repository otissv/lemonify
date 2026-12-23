import { UnreadablePictureError } from '../../ai/picture-input.ts'
import type { TextReadingEngine } from '../../ai/text-reading-engine.ts'
import type { SourceDao } from '../../dao/source-dao.ts'
import type { TextDao } from '../../dao/text-dao.ts'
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

export type ReadTextHandlerDependencies = {
  sources: SourceDao
  sourceStore: SourceStore
  texts: TextDao
  engine: TextReadingEngine
  /** The script of a person who has not chosen one (AI tools decision 93). */
  defaultScript: string
  changes: ChangePublisher
  clock: Clock
  logger: Logger
}

function worked(count: number): JobReport {
  return {
    outcome: {
      state: JobState.Done,
      result: { kind: JobKind.ReadText, worked: count },
    },
  }
}

/**
 * Reads the text in library pictures on a CPU worker (AI tools decisions 94
 * and 95): in one newly added picture, or in every picture of the owner not
 * yet read with their script, oldest first. A job for a script the owner no
 * longer reads in does nothing, as the job for their new one reads the
 * library again (decision 93). A picture that cannot be opened, or has no
 * text, keeps empty text; models that fail fail the job, so the pictures
 * wait for the next try. Cancelling stops between pictures.
 */
export class ReadTextHandler implements JobHandler {
  readonly #deps: ReadTextHandlerDependencies

  constructor(deps: ReadTextHandlerDependencies) {
    this.#deps = deps
  }

  run(items: ReadonlyArray<JobItem>): Promise<ReadonlyArray<JobReport>> {
    return runEach(
      items,
      async ({ job, context }) => {
        const { payload } = job
        if (payload.kind !== JobKind.ReadText) throw new WrongJobKindError(job)
        const current =
          (await this.#deps.texts.scriptOf(job.ownerId))?.script ??
          this.#deps.defaultScript
        if (payload.script !== current) return worked(0)
        const count =
          payload.sourceId === undefined
            ? await this.#library(job.ownerId, payload.script, context)
            : await this.#one(
                job.ownerId,
                payload.script,
                payload.sourceId,
                context,
              )
        if (count > 0) this.#tell(job.ownerId)
        return worked(count)
      },
      this.#deps.logger,
    )
  }

  async #one(
    ownerId: string,
    script: string,
    sourceId: string,
    context: JobContext,
  ): Promise<number> {
    const done = await this.#work(ownerId, script, sourceId, context)
    context.setProgress(1)
    return done ? 1 : 0
  }

  #library(
    ownerId: string,
    script: string,
    context: JobContext,
  ): Promise<number> {
    const { texts, clock } = this.#deps
    return workWaitingPictures(
      {
        countWaiting: () => texts.countWaiting(ownerId, script),
        waiting: (limit) => texts.waiting(ownerId, script, limit),
        work: (sourceId) => this.#work(ownerId, script, sourceId, context),
        tell: () => this.#tell(ownerId),
      },
      context,
      clock,
    )
  }

  /** Reads and keeps one picture's text; false when there was nothing to do. */
  async #work(
    ownerId: string,
    script: string,
    sourceId: string,
    context: JobContext,
  ): Promise<boolean> {
    if (context.signal.aborted) throw new JobCancelledError()
    const { sources, sourceStore, texts, engine, clock } = this.#deps
    const source = await sources.findById(sourceId)
    if (source === null || source.ownerId !== ownerId) return false
    if ((await texts.find(sourceId))?.script === script) return false
    let text: string
    try {
      text = await engine.read(
        await sourceStore.pathOf(source.contentHash),
        script,
      )
    } catch (error) {
      if (!(error instanceof UnreadablePictureError)) throw error
      this.#deps.logger.error('A picture could not be read for its text', {
        sourceId,
        detail:
          error.cause instanceof Error ? error.cause.message : error.message,
      })
      text = ''
    }
    return texts.put(sourceId, script, text, isoNow(clock))
  }

  #tell(ownerId: string): void {
    this.#deps.changes.publish(ownerId, { type: 'texts.changed' })
  }
}
