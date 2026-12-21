import { describe, expect, it } from 'vitest'

import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  InvalidChangeError,
  applyChange,
  planChange,
} from '@/features/pipeline/document-change'
import { createPipeline, createSharpStep } from '@/features/pipeline/pipeline'
import { createPortraitFocusStep } from '@/features/portrait-focus/portrait-focus'

const DEPTH = { digest: 'd'.repeat(64), from: 'a'.repeat(64) }

function withFocus() {
  const step = createPortraitFocusStep()
  const pipeline = applyChange(createPipeline(canvasOfSize(10, 10)), {
    type: 'add-step',
    step,
    index: 0,
  })
  return { step, pipeline }
}

describe('changing a Portrait focus step (AI tools decisions 25, 27 and 30)', () => {
  it('sets its focus, blur strength and depth of field as one change that undo takes back', () => {
    const { step, pipeline } = withFocus()
    const settings = { focus: 0.4, strength: 80, depthOfField: 0.3 }

    const planned = planChange(pipeline, {
      type: 'set-portrait-focus',
      stepId: step.id,
      settings,
    })

    expect(planned?.pipeline.steps[0]).toMatchObject({ settings })
    expect(planned?.patch.inverse).toEqual({
      type: 'set-portrait-focus',
      stepId: step.id,
      settings: step.settings,
    })
  })

  it('saves its depth, and undo takes it away again', () => {
    const { step, pipeline } = withFocus()

    const planned = planChange(pipeline, {
      type: 'set-portrait-depth',
      stepId: step.id,
      depth: DEPTH,
    })

    expect(planned?.pipeline.steps[0]).toMatchObject({ depth: DEPTH })
    expect(planned?.patch.inverse).toEqual({
      type: 'set-portrait-depth',
      stepId: step.id,
      depth: null,
    })
    const undone = applyChange(planned?.pipeline ?? pipeline, {
      type: 'set-portrait-depth',
      stepId: step.id,
      depth: null,
    })
    expect(undone.steps[0]).not.toHaveProperty('depth')
  })

  it('refuses either change on another kind of step', () => {
    const flip = createSharpStep('flip')
    const pipeline = createPipeline(canvasOfSize(10, 10), [flip])
    expect(() =>
      applyChange(pipeline, {
        type: 'set-portrait-depth',
        stepId: flip.id,
        depth: DEPTH,
      }),
    ).toThrow(InvalidChangeError)
    expect(() =>
      applyChange(pipeline, {
        type: 'set-portrait-focus',
        stepId: flip.id,
        settings: { focus: 1, strength: 1, depthOfField: 0 },
      }),
    ).toThrow(InvalidChangeError)
  })
})
