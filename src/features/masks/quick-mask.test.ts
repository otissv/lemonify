import { describe, expect, it } from 'vitest'

import {
  QuickMaskError,
  quickMaskOf,
  quickMaskSelection,
  withQuickMaskPart,
  withQuickMaskStroke,
} from '@/features/masks/quick-mask'
import type { Selection } from '@/features/painting/selection'
import { selectionCoverage } from '@/features/painting/selection-coverage'
import type { Stroke } from '@/features/painting/stroke'

const CANVAS = { width: 10, height: 10 }
const CLIP: Stroke['clip'] = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
]
const BOX = { left: 0, top: 0, right: 10, bottom: 10 }
const RECTANGLE: Selection = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [2, 2], to: [6, 6] },
    },
  ],
}

function stroke(colour: string, id = crypto.randomUUID()): Stroke {
  return {
    id,
    tool: 'paint',
    colour,
    brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: [
      [7, 8, 1],
      [9, 8, 1],
    ],
    clip: CLIP,
  }
}

function covered(selection: Selection): Uint8Array {
  return selectionCoverage(selection, CLIP, { x: 1, y: 1 }, BOX)
}

describe('Quick Mask: painting a selection with the mask tools (masks decision 13)', () => {
  it('turns the selection into a mask over the layer that selects exactly the same, inverts included', () => {
    const inverted: Selection = {
      steps: [...RECTANGLE.steps, { op: 'invert' }],
    }

    for (const selection of [RECTANGLE, inverted]) {
      const back = quickMaskSelection(quickMaskOf(selection, CLIP, CANVAS))
      expect([...covered(back)]).toEqual([...covered(selection)])
    }
  })

  it('starts from nothing selected when there is no selection, and goes on from a quick mask already made', () => {
    const empty = quickMaskOf(undefined, CLIP, CANVAS)
    expect(empty).toEqual({ mask: { density: 100, steps: [] }, canvas: CANVAS })

    const made = withQuickMaskPart(
      empty,
      RECTANGLE.steps[0] ?? { op: 'invert' },
    )
    expect(quickMaskOf(quickMaskSelection(made), CLIP, CANVAS)).toEqual(made)
  })

  it('lays brush strokes in greys on the selection, in order, the painting after the steps the first time', () => {
    const first = stroke('#ffffff')
    const second = stroke('#000000')
    const painted = withQuickMaskStroke(
      withQuickMaskStroke(quickMaskOf(RECTANGLE, CLIP, CANVAS), first),
      second,
    )

    expect(painted.mask.steps.at(-1)).toEqual({ op: 'painting' })
    expect(painted.mask.painting).toEqual({ head: second.id, count: 2 })
    expect(painted.painting).toEqual([first, second])
  })

  it('refuses a stroke that is not a brush stroke in a grey, or one made under a selection', () => {
    const applied = quickMaskOf(RECTANGLE, CLIP, CANVAS)

    expect(() => withQuickMaskStroke(applied, stroke('#ff0000'))).toThrow(
      QuickMaskError,
    )
    expect(() =>
      withQuickMaskStroke(applied, {
        id: crypto.randomUUID(),
        tool: 'clear',
        clip: CLIP,
      }),
    ).toThrow('A mask is painted with the brush only.')
  })

  it('adds shapes and gradients to the list, joined as they say', () => {
    const next = withQuickMaskPart(quickMaskOf(RECTANGLE, CLIP, CANVAS), {
      op: 'gradient',
      mode: 'subtract',
      strength: 50,
      gradient: { type: 'linear', from: [0, 0], to: [10, 0] },
    })

    expect(next.mask.steps.at(-1)).toMatchObject({
      op: 'gradient',
      mode: 'subtract',
    })
    expect(quickMaskSelection(next).steps).toHaveLength(1)
  })
})
