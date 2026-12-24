import type { Sample } from './prometheus-text.ts'

const MILLISECONDS = 1000
/** The most seconds in each bucket: a quick answer, one a person notices, and one they give up on. */
const BUCKETS = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30] as const

type Durations = {
  labels: Sample['labels']
  /** How many fell in each bucket alone. */
  counts: number[]
  totalMs: number
  count: number
}

/** How long things took, for each set of labels. */
export class Histogram {
  readonly #durations = new Map<string, Durations>()

  add(labels: Sample['labels'], ms: number): void {
    const key = JSON.stringify(labels)
    const durations = this.#durations.get(key) ?? {
      labels,
      counts: BUCKETS.map(() => 0),
      totalMs: 0,
      count: 0,
    }
    const bucket = BUCKETS.findIndex((most) => ms <= most * MILLISECONDS)
    if (bucket !== -1) {
      durations.counts[bucket] = (durations.counts[bucket] ?? 0) + 1
    }
    durations.totalMs += ms
    durations.count += 1
    this.#durations.set(key, durations)
  }

  samples(): Sample[] {
    const samples: Sample[] = []
    for (const { labels, counts, totalMs, count } of this.#durations.values()) {
      let upToHere = 0
      for (const [index, most] of BUCKETS.entries()) {
        upToHere += counts[index] ?? 0
        samples.push({
          suffix: '_bucket',
          labels: { ...labels, le: String(most) },
          value: upToHere,
        })
      }
      samples.push(
        { suffix: '_bucket', labels: { ...labels, le: '+Inf' }, value: count },
        { suffix: '_sum', labels, value: totalMs / MILLISECONDS },
        { suffix: '_count', labels, value: count },
      )
    }
    return samples
  }
}
