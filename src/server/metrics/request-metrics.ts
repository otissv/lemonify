import { MetricType } from './prometheus-text.ts'
import type { Metric, Sample } from './prometheus-text.ts'
import { Histogram } from './histogram.ts'
import { RecentCounts } from './recent-counts.ts'
import type { RecentCount } from './recent-counts.ts'

const FIRST_ERROR_STATUS = 500
const DEFAULT_SLOW_MS = 2000

export type AnsweredRequest = {
  method: string
  /** The endpoint, such as `/api/v1/documents/{id}`: never the address asked for, of which there is no end. */
  route: string
  status: number
  ms: number
  /** Whether the time is the server's own, and not how long the sender took to upload a file. */
  isTimeOwn?: boolean
}

export enum ToolOutcome {
  Ok = 'ok',
  /** Not done, with a reason the agent can act on. */
  Refused = 'refused',
  /** Went wrong on our side. */
  Failed = 'failed',
}

export type UsedTool = { tool: string; outcome: ToolOutcome; ms: number }

/** What reports to the metrics that a request was answered or a tool used. */
export type RequestCounter = Pick<RequestMetrics, 'answered' | 'usedTool'>

type RequestMetricsOptions = {
  /** Longer than this is a slow answer. */
  slowMs?: number
  now?: () => number
}

/** A number for each set of labels. */
class Counter {
  readonly #counts = new Map<string, Sample>()

  add(labels: Sample['labels']): void {
    const key = JSON.stringify(labels)
    const value = (this.#counts.get(key)?.value ?? 0) + 1
    this.#counts.set(key, { labels, value })
  }

  samples(): Sample[] {
    return [...this.#counts.values()]
  }
}

/**
 * What this web server answered since it started, for the program that reads
 * the metrics, and what it answered lately, for the alerts.
 */
export class RequestMetrics {
  readonly #slowMs: number
  readonly #requests = new Counter()
  readonly #durations = new Histogram()
  readonly #toolUses = new Counter()
  readonly #toolDurations = new Histogram()
  readonly #recent: RecentCounts

  constructor({
    slowMs = DEFAULT_SLOW_MS,
    now = Date.now,
  }: RequestMetricsOptions = {}) {
    this.#slowMs = slowMs
    this.#recent = new RecentCounts(now)
  }

  answered({
    method,
    route,
    status,
    ms,
    isTimeOwn = true,
  }: AnsweredRequest): void {
    this.#requests.add({ method, route, status: String(status) })
    this.#durations.add({ method, route }, ms)
    this.#recent.add(`${method} ${route}`, {
      isError: status >= FIRST_ERROR_STATUS,
      isSlow: isTimeOwn && ms > this.#slowMs,
    })
  }

  /** A tool may wait for a picture to be made, so its time says nothing of the server's. */
  usedTool({ tool, outcome, ms }: UsedTool): void {
    this.#toolUses.add({ tool, outcome })
    this.#toolDurations.add({ tool }, ms)
    this.#recent.add(`tool ${tool}`, {
      isError: outcome === ToolOutcome.Failed,
      isSlow: false,
    })
  }

  /** Each endpoint and tool used in the last `ms`, counted in whole minutes. */
  lately(ms: number): RecentCount[] {
    return this.#recent.within(ms)
  }

  metrics(): Metric[] {
    return [
      {
        name: 'lemonify_requests_total',
        help: 'Requests answered by this server, by endpoint and status.',
        type: MetricType.Counter,
        samples: this.#requests.samples(),
      },
      {
        name: 'lemonify_request_duration_seconds',
        help: 'How long this server took to start each answer.',
        type: MetricType.Histogram,
        samples: this.#durations.samples(),
      },
      {
        name: 'lemonify_tool_uses_total',
        help: 'Tools used by agents on this server, by how each use ended.',
        type: MetricType.Counter,
        samples: this.#toolUses.samples(),
      },
      {
        name: 'lemonify_tool_duration_seconds',
        help: 'How long each use of a tool took, with waiting for its work.',
        type: MetricType.Histogram,
        samples: this.#toolDurations.samples(),
      },
    ]
  }
}
