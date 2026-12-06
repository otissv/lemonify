import { describe, expect, it } from 'vitest'

import { REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import type { BrushStroke, Stroke } from '@/features/painting/stroke'
import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  InvalidChangeError,
  addedStroke,
  applyChange,
  planChange,
} from '@/features/pipeline/document-change'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createEmbeddedDocumentStep,
  createMaskLayerStep,
  createPipeline,
  createSharpStep,
} from '@/features/pipeline/pipeline'

const FIRST = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a31'
const SECOND = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a32'

function grey(id: string, colour = '#808080'): BrushStroke {
  return {
    id,
    tool: 'paint',
    colour,
    brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: [
      [1, 1, 1],
      [8, 8, 1],
    ],
    clip: [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
  }
}

function painted(mask: Mask, ...ids: string[]): Mask {
  return {
    ...mask,
    steps: [...mask.steps, { op: 'painting' }],
    painting: { head: ids.at(-1) ?? '', count: ids.length },
  }
}

describe('painting a mask with the brush (masks decision 6, painting decision 26)', () => {
  it("adds the stroke to a mask layer's painting, laid after its steps, as one change undo takes back", () => {
    const layer = createMaskLayerStep(REVEAL_ALL)
    const pipeline = createPipeline(canvasOfSize(10, 10), [layer])
    const change = {
      type: 'add-mask-stroke',
      stepId: layer.id,
      stroke: grey(FIRST),
    } as const

    const planned = planChange(pipeline, change)

    expect(planned?.pipeline.steps[0]).toEqual({
      ...layer,
      mask: painted(REVEAL_ALL, FIRST),
    })
    expect(planned?.patch.forward).toEqual({
      type: 'set-mask',
      stepId: layer.id,
      mask: asStepMask(painted(REVEAL_ALL, FIRST)),
    })
    expect(addedStroke(change)).toEqual(grey(FIRST))
    expect(
      applyChange(
        planned?.pipeline ?? pipeline,
        planned?.patch.inverse ?? change,
      ).steps[0],
    ).toEqual(layer)
  })

  it("paints a step's own mask, each stroke after the last, its painting laid once", () => {
    const step = {
      ...createSharpStep('blur'),
      mask: { ...asStepMask(REVEAL_ALL), pinned: false },
    }
    const once = applyChange(createPipeline(canvasOfSize(10, 10), [step]), {
      type: 'add-mask-stroke',
      stepId: step.id,
      stroke: grey(FIRST),
    })
    const twice = applyChange(once, {
      type: 'add-mask-stroke',
      stepId: step.id,
      stroke: grey(SECOND, '#ffffff'),
    })

    expect(twice.steps[0]?.mask).toEqual({
      ...asStepMask(painted(REVEAL_ALL, FIRST, SECOND)),
    })
  })

  it('refuses a step with no mask, a colour that is not a grey, and a stroke under a selection', () => {
    const plain = createPixelLayerStep()
    const masked = { ...createPixelLayerStep(), mask: asStepMask(REVEAL_ALL) }
    const pipeline = createPipeline(canvasOfSize(10, 10), [plain, masked])

    const refused: ReadonlyArray<[string, Stroke, string]> = [
      [plain.id, grey(FIRST), 'That step has no mask to paint.'],
      [masked.id, grey(FIRST, '#ff0000'), 'A mask is painted in greys only.'],
      [
        masked.id,
        {
          ...grey(FIRST),
          selection: {
            steps: [
              {
                op: 'shape',
                mode: 'add',
                strength: 100,
                shape: { kind: 'rectangle', from: [0, 0], to: [4, 4] },
              },
            ],
          },
        },
        'A mask is painted without a selection.',
      ],
    ]
    for (const [stepId, stroke, message] of refused) {
      expect(() =>
        planChange(pipeline, { type: 'add-mask-stroke', stepId, stroke }),
      ).toThrow(new InvalidChangeError(message))
    }
  })

  it('asks for a mask that follows an embedded document layer to be pinned first', () => {
    const embedded = {
      ...createEmbeddedDocumentStep([createPixelLayerStep()]),
      mask: asStepMask(REVEAL_ALL),
    }
    const pipeline = createPipeline(canvasOfSize(10, 10), [embedded])

    expect(() =>
      planChange(pipeline, {
        type: 'add-mask-stroke',
        stepId: embedded.id,
        stroke: grey(FIRST),
      }),
    ).toThrow(/Pin that mask to the canvas to paint it/)
    const pinned = { ...embedded, mask: asStepMask(REVEAL_ALL, true) }
    expect(
      planChange(createPipeline(canvasOfSize(10, 10), [pinned]), {
        type: 'add-mask-stroke',
        stepId: pinned.id,
        stroke: grey(FIRST),
      })?.pipeline.steps[0]?.mask,
    ).toMatchObject({ painting: { head: FIRST, count: 1 } })
  })

  it('paints with the brush only', () => {
    const masked = { ...createPixelLayerStep(), mask: asStepMask(REVEAL_ALL) }
    const pipeline = createPipeline(canvasOfSize(10, 10), [masked])
    const { id, points, clip } = grey(FIRST)
    const smudge: Stroke = {
      id,
      points,
      clip,
      tool: 'smudge',
      strength: 50,
      brush: { size: 6, hardness: 100, spacing: 10 },
    }

    expect(() =>
      planChange(pipeline, {
        type: 'add-mask-stroke',
        stepId: masked.id,
        stroke: smudge,
      }),
    ).toThrow(new InvalidChangeError('A mask is painted with the brush only.'))
  })
})
