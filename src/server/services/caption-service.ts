import { WorkerPool } from '@/features/ai/ai-tools'
import {
  CaptionAuthor,
  CaptionState,
  CaptionTextSchema,
  MAX_CAPTION_LENGTH,
} from '@/features/sources/caption'
import type { CaptionView } from '@/features/sources/caption'

import type { CaptionDao, CaptionRecord } from '../dao/caption-dao.ts'
import type { JobDao } from '../dao/job-dao.ts'
import type { SourceDao } from '../dao/source-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock } from '../domain/clock.ts'
import { requireOwned } from '../domain/ownership.ts'
import { NotFoundError, ValidationError } from '../errors.ts'
import type { Logger } from '../http/logger.ts'
import { JobKind } from '../jobs/job-types.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import type { JobService } from './job-service.ts'
import type { NewPictureRequests } from './new-picture-requests.ts'

const MISSING = 'That image does not exist.'
const BAD_TEXT = `Write a caption of 1 to ${MAX_CAPTION_LENGTH} characters.`

export type CaptionServiceDependencies = {
  sources: SourceDao
  captions: CaptionDao
  jobs: JobService
  jobDao: JobDao
  /** The caption model's name, which the jobs carry. */
  model: string
  changes: ChangePublisher
  clock: Clock
  logger: Logger
}

/** What the website and the command line show of a picture's caption. */
export function toCaptionView(
  sourceId: string,
  record: CaptionRecord | null,
): CaptionView {
  if (record === null)
    return {
      sourceId,
      state: CaptionState.Waiting,
      text: null,
      writtenBy: null,
    }
  return {
    sourceId,
    state: record.text === null ? CaptionState.None : CaptionState.Written,
    text: record.text,
    writtenBy: record.writtenBy,
  }
}

/**
 * Captions (AI tools decisions 85 to 90). Each library picture is captioned
 * once by Florence-2 base on a CPU worker, when it is added and for the
 * library already there; a person may write their own caption at any time,
 * which the model never writes over. Captions are alt text on exports and
 * are matched by library search.
 */
export class CaptionService implements NewPictureRequests {
  readonly #deps: CaptionServiceDependencies

  constructor(deps: CaptionServiceDependencies) {
    this.#deps = deps
  }

  async request(actor: Actor, sourceId: string): Promise<void> {
    try {
      await this.#queue(actor.userId, sourceId)
    } catch (error) {
      this.#deps.logger.error('A picture could not be queued for its caption', {
        userId: actor.userId,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /** Queues one job for each person with pictures still waiting, unless one is queued or running already; how many were queued. Run at startup and daily. */
  async queueWaiting(): Promise<number> {
    const { captions, jobDao } = this.#deps
    let queued = 0
    for (const ownerId of await captions.ownersWaiting()) {
      const active = await jobDao.listActive({
        ownerId,
        kinds: [JobKind.CaptionPictures],
      })
      const working = active.some(
        ({ payload }) =>
          payload.kind === JobKind.CaptionPictures &&
          payload.sourceId === undefined,
      )
      if (working) continue
      await this.#queue(ownerId)
      queued += 1
    }
    return queued
  }

  /** The person's picture's caption, or that it is waiting or has none. */
  async caption(actor: Actor, sourceId: string): Promise<CaptionView> {
    await this.#requireOwned(actor, sourceId)
    return toCaptionView(sourceId, await this.#deps.captions.find(sourceId))
  }

  /** Keeps the person's own caption of their picture, which the model never writes over (decision 89). */
  async write(
    actor: Actor,
    sourceId: string,
    raw: string,
  ): Promise<CaptionView> {
    const parsed = CaptionTextSchema.safeParse(raw)
    if (!parsed.success) throw new ValidationError(BAD_TEXT)
    await this.#requireOwned(actor, sourceId)
    const { captions, changes, clock } = this.#deps
    if (!(await captions.write(sourceId, parsed.data, isoNow(clock))))
      throw new NotFoundError(MISSING)
    changes.publish(actor.userId, { type: 'captions.changed' })
    return {
      sourceId,
      state: CaptionState.Written,
      text: parsed.data,
      writtenBy: CaptionAuthor.Person,
    }
  }

  async #requireOwned(actor: Actor, sourceId: string): Promise<void> {
    requireOwned(actor, await this.#deps.sources.findById(sourceId), MISSING)
  }

  async #queue(ownerId: string, sourceId?: string): Promise<void> {
    const { jobs, model } = this.#deps
    const [queued] = await jobs.enqueue({ userId: ownerId, name: '' }, [
      {
        kind: JobKind.CaptionPictures,
        payload:
          sourceId === undefined
            ? { kind: JobKind.CaptionPictures, model }
            : { kind: JobKind.CaptionPictures, model, sourceId },
        pool: WorkerPool.Cpu,
        groupKey: `caption-pictures:${ownerId}`,
      },
    ])
    if (queued === undefined) throw new Error('A caption job was not queued.')
  }
}
