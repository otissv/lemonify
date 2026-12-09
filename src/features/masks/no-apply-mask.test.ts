import { describe, expect, it } from 'vitest'

import { DocumentChangeSchema } from '@/features/pipeline/document-change'
import { strokeProblem } from '@/features/painting/stroke'

const CLIP = [
  [-10, -10],
  [50, -10],
  [50, 30],
  [-10, 30],
]
const MASK = {
  density: 100,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [20, 20] },
    },
  ],
}

describe('there is no Apply mask (masks decision 23)', () => {
  it('refuses an apply-mask change', () => {
    expect(
      DocumentChangeSchema.safeParse({
        type: 'apply-mask',
        stepId: 'layer',
        strokeId: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a21',
      }).success,
    ).toBe(false)
  })

  it('refuses a clear stroke that carries a mask, and keeps a plain clear stroke', () => {
    const clear = {
      tool: 'clear',
      id: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a02',
      clip: CLIP,
    }

    expect(strokeProblem(clear)).toBeUndefined()
    expect(
      strokeProblem({
        ...clear,
        mask: { mask: MASK, canvas: { width: 40, height: 20 } },
      }),
    ).toBeDefined()
  })
})
