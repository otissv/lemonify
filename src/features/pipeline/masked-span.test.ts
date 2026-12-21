import { describe, expect, it } from 'vitest'

import type { StepMask } from '@/features/masks/mask'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  MASKED_SPAN,
  createGroupStep,
  createSharpStep,
  firstPixelLayer,
  planSteps,
} from '@/features/pipeline/pipeline'
import { stepsBefore, stepsThrough } from '@/features/pipeline/step-input'

const MASK: StepMask = {
  density: 100,
  enabled: true,
  pinned: false,
  steps: [{ op: 'invert' }],
}

describe('a group with a mask that is on, as the planner sees it (masks decision 7)', () => {
  it('stays one span of its steps, opened inside, where a group without one is opened away', () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const flip = createSharpStep('flip')
    const inner = createGroupStep([flip])
    const group = { ...createGroupStep([blur, inner]), mask: MASK }

    expect(planSteps({ steps: [group] })).toEqual([
      {
        kind: MASKED_SPAN,
        id: group.id,
        enabled: true,
        mask: MASK,
        steps: [blur, flip],
      },
    ])
    expect(
      planSteps({ steps: [{ ...group, mask: { ...MASK, enabled: false } }] }),
    ).toEqual([blur, flip])
    expect(planSteps({ steps: [{ ...group, enabled: false }] })).toEqual([
      { ...blur, enabled: false },
      { ...flip, enabled: false },
    ])
  })

  it('finds the first layer with an image inside it', () => {
    const layer = createPixelLayerStep('2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10')
    const group = { ...createGroupStep([layer]), mask: MASK }

    expect(firstPixelLayer({ steps: [group] })).toEqual(layer)
  })

  it('shows the picture a step inside it acts on as its steps leave it, before the mask', () => {
    const before = createSharpStep('negate')
    const blur = createSharpStep('blur', { sigma: 2 })
    const flip = createSharpStep('flip')
    const group = { ...createGroupStep([blur, flip]), mask: MASK }
    const pipeline = { steps: [before, group] }

    expect(stepsBefore(pipeline, flip.id)).toEqual([before, blur])
    expect(stepsThrough(pipeline, flip.id)).toEqual([before, blur, flip])
    expect(stepsThrough(pipeline, group.id)).toEqual(planSteps(pipeline))
  })
})
