import { describe, expect, it } from 'vitest'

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
      shape: { kind: 'rectangle', from: [0, 0], to: [20, 20] },
    },
  ],
}
const PAINT = {
  tool: 'paint',
  id: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a01',
  clip: CLIP,
  colour: '#ffffff',
  brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 25 },
  points: [[1, 1, 1]],
}

function clear(mask: unknown): unknown {
  return {
    tool: 'clear',
    id: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a02',
    clip: CLIP,
    mask,
  }
}

describe('a clear stroke that applies a mask (masks decision 15)', () => {
  it('carries the mask, its painting strokes and the canvas it lay over, and where the canvas was when it was pinned', () => {
    expect(
      strokeProblem(clear({ mask: MASK, canvas: { width: 40, height: 20 } })),
    ).toBeUndefined()
    expect(
      strokeProblem(
        clear({
          mask: {
            ...MASK,
            steps: [...MASK.steps, { op: 'painting' }],
            painting: { head: PAINT.id, count: 1 },
          },
          painting: [PAINT],
          canvas: { width: 40, height: 20 },
          over: [
            [-10, 0],
            [30, 0],
            [30, 20],
            [-10, 20],
          ],
        }),
      ),
    ).toBeUndefined()
  })

  it("refuses a painting that is not every stroke of the mask's painting", () => {
    expect(
      strokeProblem(
        clear({
          mask: MASK,
          painting: [PAINT],
          canvas: { width: 40, height: 20 },
        }),
      ),
    ).toMatch(/every stroke of the mask's painting/)
  })

  it('refuses a mask whose painting holds a stroke that applies a mask itself', () => {
    const nested = clear({ mask: MASK, canvas: { width: 40, height: 20 } })

    expect(
      strokeProblem(
        clear({
          mask: MASK,
          painting: [nested],
          canvas: { width: 40, height: 20 },
        }),
      ),
    ).toMatch(/^mask\.painting\.0/)
  })

  it('refuses a canvas with no size', () => {
    expect(
      strokeProblem(clear({ mask: MASK, canvas: { width: 0, height: 20 } })),
    ).toMatch(/^mask\.canvas\.width/)
  })
})
