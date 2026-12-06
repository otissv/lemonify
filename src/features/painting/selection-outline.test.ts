import { describe, expect, it } from 'vitest'

import type { Selection } from './selection'
import { selectionOutline } from './selection-outline'

const CLIP = [
  [0, 0],
  [20, 0],
  [20, 10],
  [0, 10],
] as const

const BOX_SELECTION: Selection = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [4, 2], to: [12, 8] },
    },
  ],
}

function alphaAt(
  outline: ReturnType<typeof selectionOutline>,
  x: number,
  y: number,
): number {
  return outline.data[(y * outline.width + x) * 4 + 3] ?? 0
}

describe('the outline of a selection on the canvas (painting decision 38)', () => {
  it('marks the pixels along the edge of the selection, and nothing inside or outside it', () => {
    const outline = selectionOutline(BOX_SELECTION, CLIP, 20)

    expect(outline.scale).toBe(1)
    expect(outline.box).toEqual({ left: 0, top: 0, right: 20, bottom: 10 })
    expect(alphaAt(outline, 4, 5)).toBe(255)
    expect(alphaAt(outline, 11, 5)).toBe(255)
    expect(alphaAt(outline, 8, 2)).toBe(255)
    expect(alphaAt(outline, 8, 5)).toBe(0)
    expect(alphaAt(outline, 2, 5)).toBe(0)
  })

  it('works it out smaller for a large layer, at most as many pixels across as asked', () => {
    const outline = selectionOutline(BOX_SELECTION, CLIP, 10)

    expect(outline.scale).toBe(0.5)
    expect(outline.width).toBe(10)
    expect(outline.height).toBe(5)
  })

  it('marks the edge of the canvas where the selection runs to it', () => {
    const all: Selection = {
      steps: [
        {
          op: 'shape',
          mode: 'add',
          strength: 100,
          shape: { kind: 'lasso', points: CLIP.map(([x, y]) => [x, y]) },
        },
      ],
    }
    const outline = selectionOutline(all, CLIP, 20)

    expect(alphaAt(outline, 0, 5)).toBe(255)
    expect(alphaAt(outline, 10, 5)).toBe(0)
  })
})
