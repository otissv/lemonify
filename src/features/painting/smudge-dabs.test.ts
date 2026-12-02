import { describe, expect, it } from 'vitest'

import {
  MAX_SMUDGE_WORK,
  smudgeDabs,
  smudgeRadii,
} from '@/features/painting/smudge-dabs'
import type { SmudgeStroke } from '@/features/painting/stroke'

const WIDE: SmudgeStroke['clip'] = [
  [-1000, -1000],
  [1000, -1000],
  [1000, 1000],
  [-1000, 1000],
]

function stroke(changes: Partial<SmudgeStroke>): SmudgeStroke {
  return {
    tool: 'smudge',
    id: '00000000-0000-4000-8000-000000000001',
    strength: 80,
    brush: { size: 10, hardness: 50, spacing: 10 },
    points: [
      [0, 0, 1],
      [100, 0, 1],
    ],
    clip: WIDE,
    ...changes,
  }
}

describe('the dabs of a smudge', () => {
  it('are the brush spaced along the path, as for any stroke', () => {
    const dabs = smudgeDabs(stroke({}), { x: 1, y: 1 })

    expect(dabs).toHaveLength(101)
    expect(dabs[1]).toEqual([1, 0, 5])
  })

  it('reach as far as the brush at the scale it is drawn at', () => {
    expect(smudgeRadii(stroke({}), { x: 2, y: 0.5 })).toEqual([10, 2.5])
  })

  it('never do more than a set amount of work, however large the brush and long the stroke', () => {
    const huge = stroke({
      brush: { size: 2000, hardness: 50, spacing: 1 },
      points: [
        [-1_000_000, 0, 1],
        [1_000_000, 0, 1],
      ],
    })
    const scale = { x: 1, y: 1 }
    const radius = 2000 / 2
    const area = Math.PI * radius * radius
    const count = smudgeDabs(huge, scale).length

    expect(count * area).toBeLessThanOrEqual(MAX_SMUDGE_WORK * 1.01)
    expect(count).toBeGreaterThanOrEqual(2)
  })
})
