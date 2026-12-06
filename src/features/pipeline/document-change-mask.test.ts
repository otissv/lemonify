import { describe, expect, it } from 'vitest'

import type { Mask } from '@/features/masks/mask'
import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  InvalidChangeError,
  applyChange,
  planChange,
} from '@/features/pipeline/document-change'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createMaskLayerStep,
  createPipeline,
} from '@/features/pipeline/pipeline'
import {
  WorkflowPipelineSchema,
  holdsPainting,
} from '@/features/pipeline/input-layer-rules'

const HIDE: Mask = { density: 100, steps: [] }
const SHOW: Mask = { density: 100, steps: [{ op: 'invert' }] }
const PAINTED: Mask = {
  density: 100,
  painting: { head: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a11', count: 1 },
  steps: [{ op: 'painting' }],
}

describe('changing a mask layer (masks section 2)', () => {
  it('adds a mask layer, sets its mask as one undoable change, and undo puts it back', () => {
    const step = createMaskLayerStep(HIDE)
    const added = applyChange(createPipeline(canvasOfSize(10, 10)), {
      type: 'add-step',
      step,
      index: 0,
    })

    const planned = planChange(added, {
      type: 'set-mask',
      stepId: step.id,
      mask: SHOW,
    })

    expect(planned?.pipeline.steps[0]).toMatchObject({ mask: SHOW })
    expect(planned?.patch.inverse).toEqual({
      type: 'set-mask',
      stepId: step.id,
      mask: HIDE,
    })
    const undone = applyChange(
      planned?.pipeline ?? added,
      planned?.patch.inverse ?? {
        type: 'set-mask',
        stepId: step.id,
        mask: HIDE,
      },
    )
    expect(undone.steps[0]).toMatchObject({ mask: HIDE })
  })

  it('records nothing when the mask is the same', () => {
    const step = createMaskLayerStep(SHOW)
    const pipeline = createPipeline(canvasOfSize(10, 10), [step])

    expect(
      planChange(pipeline, { type: 'set-mask', stepId: step.id, mask: SHOW }),
    ).toBeNull()
  })

  it("refuses to take a mask layer's mask away, a bad mask, and a step that has no mask yet", () => {
    const step = createMaskLayerStep(SHOW)
    const layer = createPixelLayerStep()
    const pipeline = createPipeline(canvasOfSize(10, 10), [step, layer])

    expect(() =>
      applyChange(pipeline, { type: 'set-mask', stepId: step.id, mask: null }),
    ).toThrow('A mask layer needs a mask.')
    expect(() =>
      applyChange(pipeline, { type: 'set-mask', stepId: layer.id, mask: SHOW }),
    ).toThrow(InvalidChangeError)
    expect(() =>
      applyChange(pipeline, { type: 'set-mask', stepId: 'gone', mask: SHOW }),
    ).toThrow('That step is no longer in the pipeline.')
  })

  it('counts a painted mask as painting, which a workflow cannot hold', () => {
    const pipeline = createPipeline(canvasOfSize(10, 10), [
      createMaskLayerStep(PAINTED),
    ])

    expect(holdsPainting(pipeline)).toBe(true)
    expect(
      holdsPainting(
        createPipeline(canvasOfSize(10, 10), [createMaskLayerStep(SHOW)]),
      ),
    ).toBe(false)
    expect(WorkflowPipelineSchema.safeParse(pipeline).success).toBe(false)
  })
})
