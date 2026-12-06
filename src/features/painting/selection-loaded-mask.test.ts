import { describe, expect, it } from 'vitest'

import { maskCoverage, MaskInputError } from '@/features/masks/mask-coverage'
import type { Mask } from '@/features/masks/mask'
import { selectionProblem } from '@/features/painting/selection'
import type { Selection } from '@/features/painting/selection'
import { selectionCoverage } from '@/features/painting/selection-coverage'
import type { AppliedMask } from '@/features/painting/stroke'
import { MAX_MASK_NESTING } from '@/features/pipeline/pipeline-limits'

const CANVAS = { width: 20, height: 20 }
const CLIP: ReadonlyArray<[number, number]> = [
  [0, 0],
  [20, 0],
  [20, 20],
  [0, 20],
]
const SCALE = { x: 1, y: 1 }
const BOX = { left: 0, top: 0, right: 20, bottom: 20 }
const IMAGE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a31'

/** Shows the left half fully and fades across the right half: greys a selection of shapes could not hold. */
const GREY: Mask = {
  density: 100,
  steps: [
    {
      op: 'gradient',
      mode: 'add',
      strength: 100,
      gradient: { type: 'linear', from: [10, 0], to: [20, 0] },
    },
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [10, 20] },
    },
  ],
}

function loaded(mask: Mask, over?: AppliedMask['over']): Selection {
  return {
    steps: [
      {
        op: 'shape',
        mode: 'add',
        strength: 100,
        shape: {
          kind: 'mask',
          mask: {
            mask,
            canvas: CANVAS,
            ...(over === undefined ? {} : { over }),
          },
        },
      },
    ],
  }
}

function nested(depth: number): Mask {
  if (depth === 0) return GREY
  return {
    density: 100,
    steps: [
      {
        op: 'shape',
        mode: 'add',
        strength: 100,
        shape: {
          kind: 'mask',
          mask: { mask: nested(depth - 1), canvas: CANVAS },
        },
      },
    ],
  }
}

describe('a mask loaded as a selection (masks decision 16)', () => {
  it('selects exactly what the mask shows, greys included', () => {
    const selected = selectionCoverage(loaded(GREY), CLIP, SCALE, BOX)

    expect(selected).toEqual(
      maskCoverage(GREY, CANVAS, { images: new Map() }, SCALE, BOX),
    )
    expect(selected[10 * 20 + 2]).toBe(255)
    expect(selected[10 * 20 + 15]).toBeGreaterThan(0)
    expect(selected[10 * 20 + 15]).toBeLessThan(255)
  })

  it('lies where the mask was on the canvas, through where its space is on the layer', () => {
    const shifted = loaded(
      {
        density: 100,
        steps: [
          {
            op: 'shape',
            mode: 'add',
            strength: 100,
            shape: { kind: 'rectangle', from: [0, 0], to: [5, 5] },
          },
        ],
      },
      [
        [10, 10],
        [30, 10],
        [30, 30],
        [10, 30],
      ],
    )

    const selected = selectionCoverage(shifted, CLIP, SCALE, BOX)

    expect(selected[12 * 20 + 12]).toBe(255)
    expect(selected[2 * 20 + 2]).toBe(0)
  })

  it('joins the selection as any shape does', () => {
    const selection: Selection = {
      steps: [
        {
          op: 'shape',
          mode: 'add',
          strength: 100,
          shape: { kind: 'rectangle', from: [0, 0], to: [20, 20] },
        },
        ...loaded(GREY).steps.map((step) =>
          step.op === 'shape' ? { ...step, mode: 'subtract' as const } : step,
        ),
      ],
    }

    const selected = selectionCoverage(selection, CLIP, SCALE, BOX)

    expect(selected[10 * 20 + 2]).toBe(0)
    expect(selected[10 * 20 + 19]).toBeGreaterThan(200)
  })

  it('reads the images of the mask it carries from what it is given, and says when one is missing', () => {
    const withImage = loaded({
      density: 100,
      steps: [
        {
          op: 'image',
          mode: 'add',
          strength: 100,
          image: {
            sourceId: IMAGE,
            channel: 'alpha',
            fit: 'stretch',
            anchor: 'centre',
            x: 0,
            y: 0,
            scale: 100,
            rotation: 0,
          },
        },
      ],
    })
    const opaque = { width: 1, height: 1, data: new Uint8Array([0, 0, 0, 255]) }

    expect(() => selectionCoverage(withImage, CLIP, SCALE, BOX)).toThrow(
      MaskInputError,
    )
    const selected = selectionCoverage(withImage, CLIP, SCALE, BOX, () => ({
      images: new Map([[IMAGE, opaque]]),
    }))
    expect(selected[10 * 20 + 10]).toBe(255)
  })

  it(`refuses masks loaded inside one another more than ${MAX_MASK_NESTING} deep`, () => {
    expect(
      selectionProblem(loaded(nested(MAX_MASK_NESTING - 1))),
    ).toBeUndefined()
    expect(selectionProblem(loaded(nested(MAX_MASK_NESTING)))).toMatch(
      /inside one another/,
    )
  })
})
