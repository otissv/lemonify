import { MAX_BUCKET_RUNS } from './area-runs'
import { describe, expect, it } from 'vitest'

import {
  BucketStrokeSchema,
  GradientStrokeSchema,
  MAX_GRADIENT_STOPS,
  isBrushStroke,
  strokeProblem,
} from './stroke'
import type { BucketStroke, GradientStroke } from './stroke'

const CLIP: GradientStroke['clip'] = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
]

const GRADIENT: GradientStroke = {
  id: '00000000-0000-4000-8000-000000000001',
  tool: 'gradient',
  type: 'linear',
  from: [0, 0],
  to: [100, 0],
  stops: [
    { colour: '#000000', at: 0 },
    { colour: '#ffffff', at: 100 },
  ],
  opacity: 100,
  clip: CLIP,
}

const BUCKET: BucketStroke = {
  id: '00000000-0000-4000-8000-000000000002',
  tool: 'bucket',
  colour: '#ff0000',
  opacity: 100,
  at: [5, 5],
  tolerance: 32,
  contiguous: true,
  area: { top: 4, rows: [[2, 8], [], [3, 4, 6, 9]] },
  clip: CLIP,
}

describe('the gradient stroke (painting decision 34)', () => {
  it('takes a linear or radial gradient between colour stops', () => {
    expect(GradientStrokeSchema.parse(GRADIENT)).toEqual(GRADIENT)
    expect(strokeProblem({ ...GRADIENT, type: 'radial' })).toBeUndefined()
  })

  it('is not a brush stroke', () => {
    expect(isBrushStroke(GRADIENT)).toBe(false)
  })

  it('needs two to sixteen stops, in order, from 0 to 100', () => {
    expect(strokeProblem({ ...GRADIENT, stops: [GRADIENT.stops[0]] })).toBe(
      'stops: A gradient needs at least two colour stops.',
    )
    const many = Array.from({ length: MAX_GRADIENT_STOPS + 1 }, (_, at) => ({
      colour: '#000000',
      at,
    }))
    expect(strokeProblem({ ...GRADIENT, stops: many })).toBe(
      `stops: A gradient can have at most ${MAX_GRADIENT_STOPS} colour stops.`,
    )
    expect(
      strokeProblem({
        ...GRADIENT,
        stops: [
          { colour: '#000000', at: 60 },
          { colour: '#ffffff', at: 40 },
        ],
      }),
    ).toBe('stops: Put the colour stops in order, from 0 to 100.')
    expect(
      strokeProblem({
        ...GRADIENT,
        stops: [
          { colour: '#000000', at: -1 },
          { colour: '#ffffff', at: 100 },
        ],
      }),
    ).toMatch(/^stops\.0\.at: /)
  })

  it('needs its start and end apart', () => {
    expect(strokeProblem({ ...GRADIENT, to: [0, 0] })).toBe(
      'to: The gradient must end somewhere other than where it starts.',
    )
  })
})

describe('the paint bucket stroke (painting decisions 35 and 40)', () => {
  it('keeps the point, tolerance, contiguous and the area found, by rows', () => {
    expect(BucketStrokeSchema.parse(BUCKET)).toEqual(BUCKET)
    expect(isBrushStroke(BUCKET)).toBe(false)
  })

  it('takes a tolerance from 0 to 255 in whole steps', () => {
    expect(strokeProblem({ ...BUCKET, tolerance: 256 })).toMatch(/^tolerance: /)
    expect(strokeProblem({ ...BUCKET, tolerance: 1.5 })).toMatch(/^tolerance: /)
  })

  it('refuses a row whose runs are not in order or have no width', () => {
    expect(strokeProblem({ ...BUCKET, area: { top: 0, rows: [[5, 3]] } })).toBe(
      'area.rows.0: Give each run as a start and an end after it, in order across.',
    )
    expect(
      strokeProblem({ ...BUCKET, area: { top: 0, rows: [[1, 4, 3, 6]] } }),
    ).toBe(
      'area.rows.0: Give each run as a start and an end after it, in order across.',
    )
    expect(strokeProblem({ ...BUCKET, area: { top: 0, rows: [[1]] } })).toBe(
      'area.rows.0: Give each run as a start and an end after it, in order across.',
    )
  })

  it('refuses an area with more runs than the cap', () => {
    const row: number[] = []
    for (let run = 0; run <= MAX_BUCKET_RUNS; run += 1)
      row.push(run * 2, run * 2 + 1)
    expect(strokeProblem({ ...BUCKET, area: { top: 0, rows: [row] } })).toBe(
      `area: The area is too detailed to fill: it has more than ${MAX_BUCKET_RUNS.toLocaleString('en')} runs.`,
    )
  })
})
