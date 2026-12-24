// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import { WorkerPool } from '@/features/ai/ai-tools'

import type { JobStatisticsDao } from '../dao/job-statistics-dao.ts'
import { MemoryLogger } from '../http/logger.ts'
import { JobKind } from '../jobs/job-types.ts'
import { MetricsReport } from './metrics-report.ts'
import { RequestMetrics } from './request-metrics.ts'

const TOKEN = 'a-token-of-at-least-32-characters'
const NOW = new Date('2026-01-01T01:00:00.000Z')

let jobs: JobStatisticsDao
let asked: string[]
let logger: MemoryLogger
let requests: RequestMetrics

function report(token: string | null = TOKEN): MetricsReport {
  return new MetricsReport({
    jobs,
    logger,
    requests,
    token,
    clock: { now: () => NOW },
    openTabs: () => 3,
  })
}

function ask(authorization?: string): Request {
  return new Request('http://localhost/metrics', {
    headers: authorization === undefined ? {} : { authorization },
  })
}

beforeEach(() => {
  asked = []
  logger = new MemoryLogger()
  requests = new RequestMetrics()
  jobs = {
    queued: async (now) => {
      asked.push(now)
      return [
        {
          pool: WorkerPool.Cpu,
          kind: JobKind.Export,
          waiting: 4,
          running: 1,
          longestWaitSeconds: 12.5,
        },
      ]
    },
    endedSince: async (since) => {
      asked.push(since)
      return [
        {
          kind: JobKind.Export,
          done: 5,
          failed: 1,
          cancelled: 0,
          medianSeconds: 2,
          slowestTwentiethSeconds: 9,
        },
        {
          kind: JobKind.Preview,
          done: 0,
          failed: 0,
          cancelled: 1,
          medianSeconds: null,
          slowestTwentiethSeconds: null,
        },
      ]
    },
  }
})

describe('the metrics address', () => {
  it('is not there when no token is set, so nothing is given away by default', async () => {
    const response = await report(null).answer(ask(`Bearer ${TOKEN}`))
    expect(response.status).toBe(404)
  })

  it.each([undefined, 'Bearer wrong', `Basic ${TOKEN}`, 'Bearer '])(
    'refuses %s',
    async (authorization) => {
      const response = await report().answer(ask(authorization))
      expect(response.status).toBe(401)
      expect(response.headers.get('www-authenticate')).toBe('Bearer')
      expect(asked).toEqual([])
    },
  )

  it('gives the requests, the queue and the open tabs to a program with the token', async () => {
    requests.answered({ method: 'GET', route: '/a', status: 200, ms: 1 })
    const response = await report().answer(ask(`Bearer ${TOKEN}`))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe(
      'text/plain; version=0.0.4; charset=utf-8',
    )
    const lines = (await response.text()).split('\n')
    expect(lines).toEqual(
      expect.arrayContaining([
        'lemonify_requests_total{method="GET",route="/a",status="200"} 1',
        'lemonify_jobs{pool="cpu",kind="export",state="waiting"} 4',
        'lemonify_jobs{pool="cpu",kind="export",state="running"} 1',
        'lemonify_jobs_longest_wait_seconds{pool="cpu",kind="export"} 12.5',
        'lemonify_jobs_ended_recently{kind="export",state="failed"} 1',
        'lemonify_job_recent_duration_seconds{kind="export",quantile="0.95"} 9',
        'lemonify_open_tabs 3',
        'lemonify_queue_readable 1',
      ]),
    )
    expect(lines.join('\n')).not.toContain('kind="preview",quantile')
    expect(asked).toEqual([
      '2026-01-01T01:00:00.000Z',
      '2026-01-01T00:55:00.000Z',
    ])
  })

  it('still gives this server’s own numbers while the database cannot be read', async () => {
    jobs.queued = async () => {
      throw new Error('The database is not up.')
    }
    const response = await report().answer(ask(`Bearer ${TOKEN}`))
    expect(response.status).toBe(200)
    const text = await response.text()
    expect(text).toContain('lemonify_queue_readable 0')
    expect(text).toContain('lemonify_open_tabs 3')
    expect(logger.lines[0]?.message).toBe('The queue could not be measured')
  })
})
