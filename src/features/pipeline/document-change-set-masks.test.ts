import { describe, expect, it } from 'vitest'

import { REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { applyChange, planChange } from '@/features/pipeline/document-change'
import type { DocumentChange } from '@/features/pipeline/document-change'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createMaskLayerStep,
  createPipeline,
  createSharpStep,
} from '@/features/pipeline/pipeline'

describe('setting several masks as one change (masks decision 17)', () => {
  it('moves a mask from one step to another, and undo puts both back', () => {
    const from = { ...createPixelLayerStep(), mask: asStepMask(REVEAL_ALL) }
    const to = {
      ...createSharpStep('blur', {}),
      mask: asStepMask({ density: 50, steps: [] }),
    }
    const pipeline = createPipeline(canvasOfSize(10, 10), [from, to])
    const change: DocumentChange = {
      type: 'set-masks',
      masks: [
        { stepId: to.id, mask: asStepMask(REVEAL_ALL) },
        { stepId: from.id, mask: null },
      ],
    }

    const planned = planChange(pipeline, change)

    expect(planned?.pipeline.steps[0]).not.toHaveProperty('mask')
    expect(planned?.pipeline.steps[1]).toMatchObject({
      mask: asStepMask(REVEAL_ALL),
    })
    expect(
      applyChange(
        planned?.pipeline ?? pipeline,
        planned?.patch.inverse ?? change,
      ),
    ).toEqual(pipeline)
  })

  it("refuses to take a mask layer's mask away, and a step named twice", () => {
    const maskLayer = createMaskLayerStep(REVEAL_ALL)
    const blur = createSharpStep('blur', {})
    const pipeline = createPipeline(canvasOfSize(10, 10), [maskLayer, blur])

    expect(() =>
      applyChange(pipeline, {
        type: 'set-masks',
        masks: [{ stepId: maskLayer.id, mask: null }],
      }),
    ).toThrow(/mask layer needs a mask/)
    expect(() =>
      applyChange(pipeline, {
        type: 'set-masks',
        masks: [
          { stepId: blur.id, mask: null },
          { stepId: blur.id, mask: asStepMask(REVEAL_ALL) },
        ],
      }),
    ).toThrow()
  })
})
