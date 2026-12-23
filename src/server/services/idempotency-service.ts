import { z } from 'zod'

import { IdempotencyState } from '../dao/idempotency-dao.ts'
import type {
  IdempotencyDao,
  IdempotencyRecord,
} from '../dao/idempotency-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock } from '../domain/clock.ts'
import {
  ConflictError,
  DataIntegrityError,
  ValidationError,
  isAppError,
} from '../errors.ts'

const MILLISECONDS_PER_HOUR = 3_600_000
/** How long a key is kept; the same request sent again within it is not done again. */
const KEPT_MS = 24 * MILLISECONDS_PER_HOUR
/** No request takes this long, so one still being worked on after it lost its process. */
const ABANDONED_MS = MILLISECONDS_PER_HOUR
const MAX_KEY_LENGTH = 255

const REUSED = 'That Idempotency-Key was used for a different request.'
const WORKING = 'That request is still being worked on. Try again shortly.'
const LOST =
  'That request stopped part way. Look whether it was done before sending it again with a new key.'

const NOT_KEPT =
  'That was done already, and its answer held a secret, so it is not kept. Undo what it made, then send it again with a new key.'

const keySchema = z
  .string()
  .min(1)
  .max(MAX_KEY_LENGTH)
  .regex(/^[\x21-\x7e]+$/)

const answerSchema = z.object({ output: z.unknown().optional() })

/** A request to do once: the key its caller gave it, and what says which request it is. */
export type OnceRequest = { key: string; fingerprint: string }

export type OnceOptions = {
  /** False for an answer that holds a secret, which is never stored. */
  keepsAnswer?: boolean
}

export type IdempotencyServiceDependencies = {
  keys: IdempotencyDao
  clock: Clock
}

/**
 * Does a request once however often it is sent, by the key its caller gave
 * it. A request that was refused may be sent again with its key, since
 * nothing was done; one that failed in a way nobody expected may not, since
 * part of it may have been.
 */
export class IdempotencyService {
  readonly #deps: IdempotencyServiceDependencies

  constructor(deps: IdempotencyServiceDependencies) {
    this.#deps = deps
  }

  /** Does `work` and keeps its answer, or gives the answer it had the first time. The answer must be JSON. */
  async once<T>(
    actor: Actor,
    { key, fingerprint }: OnceRequest,
    work: () => Promise<T>,
    { keepsAnswer = true }: OnceOptions = {},
  ): Promise<T> {
    const checked = keySchema.safeParse(key)
    if (!checked.success) {
      throw new ValidationError('That Idempotency-Key is not valid.', {
        code: 'invalid_idempotency_key',
      })
    }
    const { keys, clock } = this.#deps
    const held = await keys.claim(
      {
        ownerId: actor.userId,
        key,
        fingerprint,
        state: IdempotencyState.Working,
        answer: null,
        createdAt: isoNow(clock),
      },
      this.#before(KEPT_MS),
    )
    if (held !== null) return this.#earlierAnswer(held, fingerprint) as T
    return this.#firstTime(actor, key, work, keepsAnswer)
  }

  /** Forgets the keys that have expired. */
  sweep(): Promise<number> {
    return this.#deps.keys.deleteBefore(this.#before(KEPT_MS))
  }

  #before(milliseconds: number): string {
    return new Date(
      this.#deps.clock.now().getTime() - milliseconds,
    ).toISOString()
  }

  async #firstTime<T>(
    { userId }: Actor,
    key: string,
    work: () => Promise<T>,
    keepsAnswer: boolean,
  ): Promise<T> {
    const { keys } = this.#deps
    let output: T
    try {
      output = await work()
    } catch (error) {
      if (isAppError(error)) await keys.delete(userId, key)
      else {
        await keys.settle(userId, key, {
          state: IdempotencyState.Unknown,
          answer: null,
        })
      }
      throw error
    }
    await keys.settle(userId, key, {
      state: IdempotencyState.Answered,
      answer: keepsAnswer ? JSON.stringify({ output }) : null,
    })
    return output
  }

  #earlierAnswer(held: IdempotencyRecord, fingerprint: string): unknown {
    if (held.fingerprint !== fingerprint) {
      throw new ValidationError(REUSED, { code: 'idempotency_key_reused' })
    }
    if (held.state === IdempotencyState.Answered) {
      if (held.answer !== null) return readAnswer(held.answer)
      throw new ConflictError(NOT_KEPT, { code: 'answer_not_kept' })
    }
    const lost =
      held.state === IdempotencyState.Unknown ||
      held.createdAt < this.#before(ABANDONED_MS)
    if (lost) throw new ConflictError(LOST, { code: 'outcome_unknown' })
    throw new ConflictError(WORKING, { code: 'request_in_progress' })
  }
}

function readAnswer(answer: string): unknown {
  try {
    return answerSchema.parse(JSON.parse(answer)).output
  } catch (error) {
    throw new DataIntegrityError('A kept answer could not be read.', {
      cause: error,
    })
  }
}
