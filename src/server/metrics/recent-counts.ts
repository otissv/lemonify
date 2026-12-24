const MINUTE_MS = 60_000
/** Longer than any alert looks back. */
const KEPT_MINUTES = 15

export type RecentCount = {
  name: string
  requests: number
  errors: number
  slow: number
}

type Minute = { minute: number; counts: Map<string, RecentCount> }

/** What happened in each of the last minutes, so an alert is about now and not about since the server started. */
export class RecentCounts {
  readonly #now: () => number
  #minutes: Minute[] = []

  constructor(now: () => number) {
    this.#now = now
  }

  add(
    name: string,
    { isError, isSlow }: { isError: boolean; isSlow: boolean },
  ): void {
    const { counts } = this.#thisMinute()
    const count = counts.get(name) ?? { name, requests: 0, errors: 0, slow: 0 }
    count.requests += 1
    if (isError) count.errors += 1
    if (isSlow) count.slow += 1
    counts.set(name, count)
  }

  /** The totals of the last `ms`, the minute that is not over yet included. */
  within(ms: number): RecentCount[] {
    const first = this.#minute() - Math.ceil(ms / MINUTE_MS) + 1
    const totals = new Map<string, RecentCount>()
    for (const { minute, counts } of this.#minutes) {
      if (minute < first) continue
      for (const count of counts.values()) {
        const total = totals.get(count.name)
        totals.set(count.name, {
          name: count.name,
          requests: (total?.requests ?? 0) + count.requests,
          errors: (total?.errors ?? 0) + count.errors,
          slow: (total?.slow ?? 0) + count.slow,
        })
      }
    }
    return [...totals.values()]
  }

  #minute(): number {
    return Math.floor(this.#now() / MINUTE_MS)
  }

  #thisMinute(): Minute {
    const minute = this.#minute()
    const latest = this.#minutes.at(-1)
    if (latest?.minute === minute) return latest
    const added: Minute = { minute, counts: new Map() }
    const oldest = minute - KEPT_MINUTES
    this.#minutes = this.#minutes.filter((each) => each.minute > oldest)
    this.#minutes.push(added)
    return added
  }
}
