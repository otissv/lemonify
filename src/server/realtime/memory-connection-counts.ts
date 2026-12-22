import type { ConnectionCounts, ConnectionLimits } from './connection-counts.ts'

/** Stands in for the Valkey one in tests. `open` holds when each connection stops counting. */
export class MemoryConnectionCounts implements ConnectionCounts {
  readonly #limits: ConnectionLimits
  readonly #now: () => number
  readonly #open: Map<string, Map<string, number>>

  constructor(
    limits: ConnectionLimits,
    now: () => number = Date.now,
    open: Map<string, Map<string, number>> = new Map(),
  ) {
    this.#limits = limits
    this.#now = now
    this.#open = open
  }

  #of(userId: string): Map<string, number> {
    const mine = this.#open.get(userId) ?? new Map<string, number>()
    this.#open.set(userId, mine)
    for (const [id, until] of mine) if (until <= this.#now()) mine.delete(id)
    return mine
  }

  async take(userId: string, connectionId: string): Promise<boolean> {
    const mine = this.#of(userId)
    if (mine.size >= this.#limits.perUser) return false
    mine.set(connectionId, this.#now() + this.#limits.lastsMs)
    return true
  }

  async keep(
    userId: string,
    connectionIds: ReadonlyArray<string>,
  ): Promise<void> {
    const mine = this.#of(userId)
    for (const id of connectionIds) {
      mine.set(id, this.#now() + this.#limits.lastsMs)
    }
  }

  async release(userId: string, connectionId: string): Promise<void> {
    this.#of(userId).delete(connectionId)
  }
}
