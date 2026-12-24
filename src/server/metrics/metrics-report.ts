import { createHash, timingSafeEqual } from 'node:crypto'

import { bearerToken } from '@/features/api-keys/bearer-token'

import type {
  EndedJobs,
  JobStatisticsDao,
  QueuedJobs,
} from '../dao/job-statistics-dao.ts'
import type { Clock } from '../domain/clock.ts'
import type { Logger } from '../http/logger.ts'
import {
  MetricType,
  PROMETHEUS_MEDIA_TYPE,
  prometheusText,
} from './prometheus-text.ts'
import type { Metric, Sample } from './prometheus-text.ts'
import type { RequestMetrics } from './request-metrics.ts'

/** How far back "recently" goes. */
export const RECENT_MS = 5 * 60_000

type MetricsReportDependencies = {
  requests: Pick<RequestMetrics, 'metrics'>
  jobs: JobStatisticsDao
  /** What the program that reads them must send; null when nobody may. */
  token: string | null
  openTabs(): number
  clock: Clock
  logger: Logger
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest()
}

function isSame(given: string, expected: string): boolean {
  return timingSafeEqual(digest(given), digest(expected))
}

function gauge(
  name: string,
  help: string,
  samples: ReadonlyArray<Sample>,
): Metric {
  return { name, help, type: MetricType.Gauge, samples }
}

function queueMetrics(queued: ReadonlyArray<QueuedJobs>): Metric[] {
  const counts: Sample[] = []
  const waits: Sample[] = []
  for (const each of queued) {
    const { pool, kind, waiting, running, longestWaitSeconds } = each
    counts.push(
      { labels: { pool, kind, state: 'waiting' }, value: waiting },
      { labels: { pool, kind, state: 'running' }, value: running },
    )
    waits.push({ labels: { pool, kind }, value: longestWaitSeconds })
  }
  return [
    gauge(
      'lemonify_jobs',
      'Jobs that have not ended, on every server.',
      counts,
    ),
    gauge(
      'lemonify_jobs_longest_wait_seconds',
      'How long the job that waits longest has waited.',
      waits,
    ),
  ]
}

function endedMetrics(ended: ReadonlyArray<EndedJobs>): Metric[] {
  const counts: Sample[] = []
  const durations: Sample[] = []
  for (const each of ended) {
    const { kind, done, failed, cancelled } = each
    counts.push(
      { labels: { kind, state: 'done' }, value: done },
      { labels: { kind, state: 'failed' }, value: failed },
      { labels: { kind, state: 'cancelled' }, value: cancelled },
    )
    const { medianSeconds, slowestTwentiethSeconds } = each
    if (medianSeconds === null || slowestTwentiethSeconds === null) continue
    durations.push(
      { labels: { kind, quantile: '0.5' }, value: medianSeconds },
      { labels: { kind, quantile: '0.95' }, value: slowestTwentiethSeconds },
    )
  }
  return [
    gauge(
      'lemonify_jobs_ended_recently',
      'Jobs that ended in the last 5 minutes, on every server.',
      counts,
    ),
    gauge(
      'lemonify_job_recent_duration_seconds',
      'How long the jobs that ended in the last 5 minutes ran.',
      durations,
    ),
  ]
}

/**
 * What a monitoring program reads: this server's requests, and the queue every
 * server shares. It tells a stranger how busy the website is and what it runs,
 * so it is only for a program with the token.
 */
export class MetricsReport {
  readonly #deps: MetricsReportDependencies

  constructor(deps: MetricsReportDependencies) {
    this.#deps = deps
  }

  async answer({ headers }: Request): Promise<Response> {
    const { token } = this.#deps
    if (token === null) return new Response('Not found', { status: 404 })
    const given = bearerToken(headers)
    if (given === null || !isSame(given, token)) {
      return new Response('Unauthorized', {
        status: 401,
        headers: { 'WWW-Authenticate': 'Bearer' },
      })
    }
    return new Response(prometheusText(await this.#metrics()), {
      headers: { 'Content-Type': PROMETHEUS_MEDIA_TYPE },
    })
  }

  async #metrics(): Promise<Metric[]> {
    const { requests, openTabs } = this.#deps
    return [
      ...requests.metrics(),
      gauge('lemonify_open_tabs', 'Tabs connected to this server.', [
        { labels: {}, value: openTabs() },
      ]),
      ...(await this.#ofTheQueue()),
    ]
  }

  async #ofTheQueue(): Promise<Metric[]> {
    const { jobs, clock, logger } = this.#deps
    const now = clock.now()
    const since = new Date(now.getTime() - RECENT_MS)
    try {
      const queued = await jobs.queued(now.toISOString())
      const ended = await jobs.endedSince(since.toISOString())
      return [readable(true), ...queueMetrics(queued), ...endedMetrics(ended)]
    } catch (error) {
      logger.error('The queue could not be measured', {
        detail: error instanceof Error ? error.message : String(error),
      })
      return [readable(false)]
    }
  }
}

function readable(isReadable: boolean): Metric {
  return gauge(
    'lemonify_queue_readable',
    'Whether the queue could be read; without it nothing below is there.',
    [{ labels: {}, value: isReadable ? 1 : 0 }],
  )
}
