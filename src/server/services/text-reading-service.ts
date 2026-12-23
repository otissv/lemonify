import { WorkerPool } from '@/features/ai/ai-tools'
import {
  PictureTextState,
  textScriptChangeSchema,
} from '@/features/sources/picture-text'
import type {
  PictureTextView,
  TextScriptChoice,
  TextScriptView,
} from '@/features/sources/picture-text'

import type { JobDao } from '../dao/job-dao.ts'
import type { SourceDao } from '../dao/source-dao.ts'
import type { TextDao, TextRecord } from '../dao/text-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { changeTime } from '../domain/clock.ts'
import type { Clock } from '../domain/clock.ts'
import { requireOwned } from '../domain/ownership.ts'
import { ConflictError, ValidationError } from '../errors.ts'
import type { Logger } from '../http/logger.ts'
import { JobKind } from '../jobs/job-types.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import { checkedInput } from './checked-input.ts'
import type { JobService } from './job-service.ts'
import type { NewPictureRequests } from './new-picture-requests.ts'

const MISSING = 'That image does not exist.'
const NOT_A_CHOICE = 'That is not a choice of script.'
const OUT_OF_DATE =
  'Another script was chosen somewhere else. Look at it again, then choose.'

function outOfDate(): ConflictError {
  return new ConflictError(OUT_OF_DATE, {
    code: 'out_of_date',
    field: 'revision',
  })
}

export type TextReadingServiceDependencies = {
  sources: SourceDao
  texts: TextDao
  jobs: JobService
  jobDao: JobDao
  /** The scripts a person can choose, from the pinned catalogue. */
  scripts: ReadonlyArray<TextScriptChoice>
  defaultScript: string
  changes: ChangePublisher
  clock: Clock
  logger: Logger
}

/** What the website and the command line show of the text read in a picture, given the owner's script. */
export function toPictureTextView(
  sourceId: string,
  record: TextRecord | null,
  script: string,
): PictureTextView {
  const text = record === null || record.text === '' ? null : record.text
  if (record === null || record.script !== script)
    return { sourceId, state: PictureTextState.Waiting, text }
  return {
    sourceId,
    state: text === null ? PictureTextState.None : PictureTextState.Read,
    text,
  }
}

/**
 * Text reading (AI tools decisions 92 to 98). The text in each library
 * picture is read by PaddleOCR on a CPU worker, in the script its owner
 * chose, when the picture is added and for the library already there. A
 * person who chooses another script has their library read again in the
 * background; the old text stays searchable meanwhile (decision 93). The
 * text is matched by library search and shown read-only (decision 96).
 */
export class TextReadingService implements NewPictureRequests {
  readonly #deps: TextReadingServiceDependencies

  constructor(deps: TextReadingServiceDependencies) {
    this.#deps = deps
  }

  async request(actor: Actor, sourceId: string): Promise<void> {
    try {
      await this.#queue(
        actor.userId,
        await this.#scriptOf(actor.userId),
        sourceId,
      )
    } catch (error) {
      this.#deps.logger.error('A picture could not be queued for its text', {
        userId: actor.userId,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /** Queues one job for each person with pictures not yet read in their script, unless one is queued or running; how many were queued. Run at startup and daily. */
  async queueWaiting(): Promise<number> {
    let queued = 0
    for (const { ownerId, script } of await this.#deps.texts.ownersWaiting(
      this.#deps.defaultScript,
    )) {
      if (await this.#queueLibrary(ownerId, script)) queued += 1
    }
    return queued
  }

  /** The text read in the person's picture, or that it is waiting or has none. */
  async text(actor: Actor, sourceId: string): Promise<PictureTextView> {
    requireOwned(actor, await this.#deps.sources.findById(sourceId), MISSING)
    const record = await this.#deps.texts.find(sourceId)
    return toPictureTextView(
      sourceId,
      record,
      await this.#scriptOf(actor.userId),
    )
  }

  /** The script the person reads text in, and the scripts they can choose. */
  async script(actor: Actor): Promise<TextScriptView> {
    const { texts, defaultScript, scripts } = this.#deps
    const chosen = await texts.scriptOf(actor.userId)
    return {
      script: chosen?.script ?? defaultScript,
      updatedAt: chosen?.updatedAt ?? null,
      scripts: [...scripts],
    }
  }

  /**
   * Keeps the person's script and has their library read again in it (decision
   * 93). The input names the revision (`updatedAt`) it was chosen on, and is
   * refused when another was chosen since.
   */
  async setScript(actor: Actor, input: unknown): Promise<TextScriptView> {
    const { scripts, texts, changes, clock } = this.#deps
    const { script, revision } = checkedInput(
      textScriptChangeSchema,
      input,
      NOT_A_CHOICE,
    )
    if (!scripts.some(({ id }) => id === script)) {
      const known = scripts.map(({ id }) => id).join(', ')
      throw new ValidationError(`Choose one of these scripts: ${known}.`, {
        field: 'script',
      })
    }
    const held = await this.script(actor)
    if (held.updatedAt !== revision) throw outOfDate()
    if (held.script === script) return held
    const isKept = await texts.setScript(
      actor.userId,
      { script, updatedAt: changeTime(clock, revision) },
      revision,
    )
    if (!isKept) throw outOfDate()
    changes.publish(actor.userId, { type: 'texts.changed' })
    await this.#queueLibrary(actor.userId, script)
    return this.script(actor)
  }

  async #scriptOf(ownerId: string): Promise<string> {
    return (
      (await this.#deps.texts.scriptOf(ownerId))?.script ??
      this.#deps.defaultScript
    )
  }

  /** Queues a job for the owner's library in the script unless one is queued or running; whether it queued one. */
  async #queueLibrary(ownerId: string, script: string): Promise<boolean> {
    const active = await this.#deps.jobDao.listActive({
      ownerId,
      kinds: [JobKind.ReadText],
    })
    const working = active.some(
      ({ payload }) =>
        payload.kind === JobKind.ReadText &&
        payload.sourceId === undefined &&
        payload.script === script,
    )
    if (working) return false
    await this.#queue(ownerId, script)
    return true
  }

  async #queue(
    ownerId: string,
    script: string,
    sourceId?: string,
  ): Promise<void> {
    const [queued] = await this.#deps.jobs.enqueue(
      { userId: ownerId, name: '' },
      [
        {
          kind: JobKind.ReadText,
          payload:
            sourceId === undefined
              ? { kind: JobKind.ReadText, script }
              : { kind: JobKind.ReadText, script, sourceId },
          pool: WorkerPool.Cpu,
          groupKey: `read-text:${ownerId}`,
        },
      ],
    )
    if (queued === undefined)
      throw new Error('A text reading job was not queued.')
  }
}
