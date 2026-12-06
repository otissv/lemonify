import { MAX_STROKE_COORDINATE } from '@/features/painting/stroke-limits'
import { describe, expect, it } from 'vitest'

import {
  MAX_STROKE_POINTS,
  StrokeSchema,
  strokeProblem,
} from '@/features/painting/stroke'
import type { Stroke } from '@/features/painting/stroke'

const CLIP: Stroke['clip'] = [
  [0, 0],
  [100, 0],
  [100, 50],
  [0, 50],
]

function paint(overrides: Partial<Record<string, unknown>> = {}): unknown {
  return {
    id: '3f2b1c5e-6a7d-4e8f-9a0b-1c2d3e4f5a6b',
    tool: 'paint',
    colour: '#ff8000',
    brush: { size: 12, hardness: 80, opacity: 100, flow: 100, spacing: 10 },
    points: [
      [10, 10, 0.5],
      [20, 12, 0.6],
    ],
    clip: CLIP,
    ...overrides,
  }
}

function smudge(overrides: Partial<Record<string, unknown>> = {}): unknown {
  return {
    id: '3f2b1c5e-6a7d-4e8f-9a0b-1c2d3e4f5a6c',
    tool: 'smudge',
    strength: 60,
    brush: { size: 12, hardness: 50, spacing: 10 },
    points: [
      [10, 10, 1],
      [30, 10, 1],
    ],
    clip: CLIP,
    ...overrides,
  }
}

function sampled(
  tool: 'clone' | 'heal',
  overrides: Partial<Record<string, unknown>> = {},
): unknown {
  return {
    id: '3f2b1c5e-6a7d-4e8f-9a0b-1c2d3e4f5a6d',
    tool,
    brush: { size: 12, hardness: 80, opacity: 100, flow: 100, spacing: 10 },
    offset: [-40, 15.5],
    sampling: 'before',
    points: [
      [10, 10, 1],
      [30, 10, 1],
    ],
    clip: CLIP,
    ...overrides,
  }
}

describe('StrokeSchema', () => {
  it.each(['clone', 'heal'] as const)(
    'takes a %s stroke: a full brush, the offset to its source in layer pixels, and what it samples',
    (tool) => {
      expect(StrokeSchema.safeParse(sampled(tool)).success).toBe(true)
      expect(
        StrokeSchema.safeParse(sampled(tool, { sampling: 'live' })).success,
      ).toBe(true)
      expect(strokeProblem(sampled(tool, { sampling: 'after' }))).toMatch(
        /^sampling: /,
      )
      expect(strokeProblem(sampled(tool, { offset: [1] }))).toMatch(/^offset/)
      expect(
        strokeProblem(
          sampled(tool, { offset: [2 * MAX_STROKE_COORDINATE + 1, 0] }),
        ),
      ).toMatch(/^offset\.0: /)
      expect(strokeProblem(sampled(tool, { offset: undefined }))).toMatch(
        /^offset: /,
      )
      expect(strokeProblem(sampled(tool, { colour: '#ff8000' }))).toMatch(
        /colour/,
      )
      expect(
        strokeProblem(
          sampled(tool, { brush: { size: 12, hardness: 50, spacing: 10 } }),
        ),
      ).toMatch(/^brush\.opacity: /)
    },
  )

  it('takes a paint stroke and an eraser stroke', () => {
    expect(StrokeSchema.safeParse(paint()).success).toBe(true)
    const { colour: _colour, ...rest } = paint() as Record<string, unknown>
    expect(StrokeSchema.safeParse({ ...rest, tool: 'eraser' }).success).toBe(
      true,
    )
  })

  it('takes a smudge stroke: a strength and the brush shape it needs, with no colour, opacity or flow', () => {
    expect(StrokeSchema.safeParse(smudge()).success).toBe(true)
    expect(strokeProblem(smudge({ strength: 0 }))).toMatch(/^strength: /)
    expect(strokeProblem(smudge({ strength: 101 }))).toMatch(/^strength: /)
    expect(strokeProblem(smudge({ strength: undefined }))).toMatch(
      /^strength: /,
    )
    expect(strokeProblem(smudge({ colour: '#ff8000' }))).toMatch(/colour/)
    expect(
      strokeProblem(
        smudge({
          brush: { size: 12, hardness: 50, spacing: 10, opacity: 100 },
        }),
      ),
    ).toMatch(/opacity/)
  })

  it('refuses a bad value and names the field', () => {
    expect(strokeProblem(paint({ colour: 'orange' }))).toMatch(/^colour: /)
    expect(
      strokeProblem(
        paint({
          brush: {
            size: 0,
            hardness: 80,
            opacity: 100,
            flow: 100,
            spacing: 10,
          },
        }),
      ),
    ).toMatch(/^brush\.size: /)
    expect(strokeProblem(paint({ points: [[1, 2, 3]] }))).toMatch(
      /^points\.0\.2: /,
    )
    expect(strokeProblem(paint({ points: [] }))).toMatch(/^points: /)
    expect(strokeProblem(paint({ tool: 'stamp' }))).toMatch(/^tool: /)
    expect(strokeProblem(paint({ extra: 1 }))).toMatch(/extra/)
  })

  it('refuses a stroke with more points than one request may carry', () => {
    const points = Array.from({ length: MAX_STROKE_POINTS + 1 }, (_, index) => [
      index,
      0,
      1,
    ])

    expect(strokeProblem(paint({ points }))).toMatch(
      new RegExp(`^points: .*${MAX_STROKE_POINTS.toLocaleString('en')}`),
    )
  })

  it('is undefined for a stroke with no problem', () => {
    expect(strokeProblem(paint())).toBeUndefined()
  })
})
