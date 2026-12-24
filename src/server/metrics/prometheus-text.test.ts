// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { MetricType, prometheusText } from './prometheus-text.ts'

describe('the metrics as text', () => {
  it('gives each its help, its type and a line for each value', () => {
    expect(
      prometheusText([
        {
          name: 'lemonify_requests_total',
          help: 'Requests answered.',
          type: MetricType.Counter,
          samples: [
            { labels: { method: 'GET', route: '/documents' }, value: 3 },
            { labels: {}, value: 0.25 },
          ],
        },
      ]),
    ).toBe(
      [
        '# HELP lemonify_requests_total Requests answered.',
        '# TYPE lemonify_requests_total counter',
        'lemonify_requests_total{method="GET",route="/documents"} 3',
        'lemonify_requests_total 0.25',
        '',
      ].join('\n'),
    )
  })

  it('writes the lines of a histogram under their own endings', () => {
    const text = prometheusText([
      {
        name: 'seconds',
        help: 'How long.',
        type: MetricType.Histogram,
        samples: [
          { suffix: '_bucket', labels: { le: '+Inf' }, value: 1 },
          { suffix: '_count', labels: {}, value: 1 },
        ],
      },
    ])
    expect(text).toContain('seconds_bucket{le="+Inf"} 1\nseconds_count 1\n')
  })

  it('escapes what would end a label', () => {
    const text = prometheusText([
      {
        name: 'a',
        help: 'b',
        type: MetricType.Gauge,
        samples: [{ labels: { x: 'q"\\\n' }, value: 1 }],
      },
    ])
    expect(text).toContain('a{x="q\\"\\\\\\n"} 1')
  })
})
