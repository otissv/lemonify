import { MAX_FILL_CORNERS } from './stroke-limits'
import { describe, expect, it } from 'vitest'

import { StrokeSchema, strokeProblem } from './stroke'
import { savedStroke, strokeDigestText } from './stroke-digest'

const FILL = {
  id: '00000000-0000-4000-8000-000000000001',
  tool: 'fill',
  colour: '#00ff00',
  opacity: 100,
  outline: [
    [0, 0],
    [10, 0],
    [10, 10],
  ],
  clip: [
    [0, 0],
    [100, 0],
    [100, 100],
    [0, 100],
  ],
}

describe('the fill stroke (agent painting decision 4)', () => {
  it('is a stroke that can be saved', () => {
    expect(strokeProblem(FILL)).toBeUndefined()
  })

  it('needs at least three corners', () => {
    expect(
      strokeProblem({
        ...FILL,
        outline: [
          [0, 0],
          [1, 1],
        ],
      }),
    ).toBe('outline: A fill needs at least three corners.')
  })

  it('has at most so many corners', () => {
    const outline = Array.from({ length: MAX_FILL_CORNERS + 1 }, (_, index) => [
      index,
      index % 2,
    ])

    expect(strokeProblem({ ...FILL, outline })).toMatch(/^outline: /)
  })

  it('has an opacity from 1 to 100 and a colour like #ff8000', () => {
    expect(strokeProblem({ ...FILL, opacity: 0 })).toMatch(/^opacity: /)
    expect(strokeProblem({ ...FILL, colour: 'green' })).toBe(
      'colour: Use a colour like #ff8000.',
    )
  })

  it('takes no brush or points', () => {
    expect(strokeProblem({ ...FILL, points: [[0, 0, 1]] })).toMatch(/points/)
  })

  it('is saved as it is, its outline not simplified, and named in the digest of the painting up to it', () => {
    const fill = StrokeSchema.parse(FILL)

    expect(savedStroke(fill)).toStrictEqual(fill)
    expect(strokeDigestText('parent', fill)).toBe(
      `parent\n${JSON.stringify(fill)}`,
    )
  })
})
