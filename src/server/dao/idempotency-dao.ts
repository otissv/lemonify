export const IdempotencyState = {
  /** The request is being worked on, or its process died while it was. */
  Working: 'working',
  /** It was answered; the answer is kept, unless it held a secret. */
  Answered: 'answered',
  /** It failed in a way nobody expected, so part of it may have been done. */
  Unknown: 'unknown',
} as const

export type IdempotencyState =
  (typeof IdempotencyState)[keyof typeof IdempotencyState]

export type IdempotencyRecord = {
  ownerId: string
  key: string
  /** Says which request the key was used for, without keeping what was in it. */
  fingerprint: string
  state: IdempotencyState
  /** What the endpoint answered, as JSON; null until it is answered, and for an answer that is not kept. */
  answer: string | null
  createdAt: string
}

/** Where the Idempotency-Keys each User sent are kept. */
export interface IdempotencyDao {
  /**
   * Stores the record, unless the User already used the key at or after
   * `expiredBefore`; then nothing is stored and that record is returned. An
   * older one is replaced. Of two calls at once, only one stores its record.
   */
  claim(
    record: IdempotencyRecord,
    expiredBefore: string,
  ): Promise<IdempotencyRecord | null>
  /** Says how the claimed request ended. */
  settle(
    ownerId: string,
    key: string,
    end: Pick<IdempotencyRecord, 'state' | 'answer'>,
  ): Promise<void>
  /** Forgets the key, so it can be used again. */
  delete(ownerId: string, key: string): Promise<void>
  /** Forgets every key first used before `cutoff`. Returns how many. */
  deleteBefore(cutoff: string): Promise<number>
}
