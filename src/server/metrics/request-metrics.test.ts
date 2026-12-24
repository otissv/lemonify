// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import { prometheusText } from './prometheus-text.ts'
import { RequestMetrics, ToolOutcome } from './request-metrics.ts'
import type { AnsweredRequest } from './request-metrics.ts'

const MINUTE = 60_000
const SLOW_MS = 2000

let now: number
let metrics: RequestMetrics

function answer(overrides: Partial<AnsweredRequest> = {}): void {
  metrics.answered({
    method: 'GET',
    route: '/api/v1/documents',
    status: 200,
    ms: 20,
    ...overrides,
  })
}

function text(): string {
  return prometheusText(metrics.metrics())
}

beforeEach(() => {
  now = 10 * MINUTE
  metrics = new RequestMetrics({ slowMs: SLOW_MS, now: () => now })
})

describe('the request metrics', () => {
  it('count the requests of each endpoint by what they were answered', () => {
    answer()
    answer()
    answer({ status: 500 })
    answer({ route: '/api/v1/documents/{id}', method: 'PATCH' })
    expect(text()).toContain(
      'lemonify_requests_total{method="GET",route="/api/v1/documents",status="200"} 2',
    )
    expect(text()).toContain(
      'lemonify_requests_total{method="GET",route="/api/v1/documents",status="500"} 1',
    )
    expect(text()).toContain(
      'lemonify_requests_total{method="PATCH",route="/api/v1/documents/{id}",status="200"} 1',
    )
  })

  it('say how long answers took, as a histogram that adds up', () => {
    answer({ ms: 20 })
    answer({ ms: 700 })
    answer({ ms: 60_000 })
    const labels = 'method="GET",route="/api/v1/documents"'
    const name = 'lemonify_request_duration_seconds'
    expect(text()).toContain(`${name}_bucket{${labels},le="0.01"} 0`)
    expect(text()).toContain(`${name}_bucket{${labels},le="0.025"} 1`)
    expect(text()).toContain(`${name}_bucket{${labels},le="1"} 2`)
    expect(text()).toContain(`${name}_bucket{${labels},le="+Inf"} 3`)
    expect(text()).toContain(`${name}_sum{${labels}} 60.72`)
    expect(text()).toContain(`${name}_count{${labels}} 3`)
  })

  it('count the uses of each tool of an agent apart', () => {
    metrics.usedTool({ tool: 'edit', outcome: ToolOutcome.Ok, ms: 5 })
    metrics.usedTool({ tool: 'edit', outcome: ToolOutcome.Failed, ms: 5 })
    expect(text()).toContain(
      'lemonify_tool_uses_total{tool="edit",outcome="failed"} 1',
    )
    expect(text()).toContain(
      'lemonify_tool_duration_seconds_count{tool="edit"} 2',
    )
  })
})

describe('what happened lately', () => {
  it('counts each endpoint’s requests, errors and slow answers', () => {
    answer()
    answer({ status: 404 })
    answer({ status: 503 })
    answer({ ms: SLOW_MS + 1 })
    metrics.usedTool({ tool: 'edit', outcome: ToolOutcome.Refused, ms: 9000 })
    metrics.usedTool({ tool: 'edit', outcome: ToolOutcome.Failed, ms: 1 })
    expect(metrics.lately(5 * MINUTE)).toEqual([
      { name: 'GET /api/v1/documents', requests: 4, errors: 1, slow: 1 },
      { name: 'tool edit', requests: 2, errors: 1, slow: 0 },
    ])
  })

  it('does not call an answer slow whose time is the sender’s or a worker’s', () => {
    answer({ ms: 60_000, isTimeOwn: false })
    expect(metrics.lately(5 * MINUTE)).toMatchObject([{ slow: 0 }])
  })

  it('forgets what is longer ago than was asked', () => {
    answer({ status: 500 })
    now += 4 * MINUTE
    answer()
    expect(metrics.lately(5 * MINUTE)).toMatchObject([
      { requests: 2, errors: 1 },
    ])
    now += 2 * MINUTE
    expect(metrics.lately(5 * MINUTE)).toMatchObject([
      { requests: 1, errors: 0 },
    ])
    now += 10 * MINUTE
    expect(metrics.lately(5 * MINUTE)).toEqual([])
  })
})
