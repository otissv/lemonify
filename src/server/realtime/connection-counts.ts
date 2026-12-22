import { z } from 'zod'

import type { Valkey } from '../valkey/valkey.ts'

/** How many connections each person has open, on every web server together. */
export interface ConnectionCounts {
  /** Counts one more, unless the person has as many as they may. */
  take(userId: string, connectionId: string): Promise<boolean>
  /** Says these are still open; one not kept for a while stops counting, as when its server died. */
  keep(userId: string, connectionIds: ReadonlyArray<string>): Promise<void>
  release(userId: string, connectionId: string): Promise<void>
}

export type ConnectionLimits = {
  perUser: number
  /** How long a connection counts without being kept. */
  lastsMs: number
}

/** A sorted set for each person: every connection with when it stops counting, by the store's own clock. */
const TAKE_SCRIPT = `
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[1]) then return 0 end
redis.call('ZADD', KEYS[1], now + tonumber(ARGV[2]), ARGV[3])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1
`

const KEEP_SCRIPT = `
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
for i = 2, #ARGV do
  redis.call('ZADD', KEYS[1], now + tonumber(ARGV[1]), ARGV[i])
end
redis.call('PEXPIRE', KEYS[1], ARGV[1])
return 1
`

const RELEASE_SCRIPT = `return redis.call('ZREM', KEYS[1], ARGV[1])`

const TAKEN = 1
const answerSchema = z.number().int()

export class ValkeyConnectionCounts implements ConnectionCounts {
  readonly #valkey: Pick<Valkey, 'run' | 'key'>
  readonly #limits: ConnectionLimits

  constructor(valkey: Pick<Valkey, 'run' | 'key'>, limits: ConnectionLimits) {
    this.#valkey = valkey
    this.#limits = limits
  }

  #keyOf(userId: string): string {
    return this.#valkey.key(`connections:{${userId}}`)
  }

  async take(userId: string, connectionId: string): Promise<boolean> {
    const { perUser, lastsMs } = this.#limits
    const answer = await this.#valkey.run(
      TAKE_SCRIPT,
      [this.#keyOf(userId)],
      [perUser, lastsMs, connectionId],
    )
    return answerSchema.parse(answer) === TAKEN
  }

  async keep(
    userId: string,
    connectionIds: ReadonlyArray<string>,
  ): Promise<void> {
    if (connectionIds.length === 0) return
    await this.#valkey.run(
      KEEP_SCRIPT,
      [this.#keyOf(userId)],
      [this.#limits.lastsMs, ...connectionIds],
    )
  }

  async release(userId: string, connectionId: string): Promise<void> {
    await this.#valkey.run(
      RELEASE_SCRIPT,
      [this.#keyOf(userId)],
      [connectionId],
    )
  }
}
