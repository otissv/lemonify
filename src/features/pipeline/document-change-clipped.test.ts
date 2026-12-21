import { describe, expect, it } from 'vitest'

import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  NOTHING_TO_CLIP_TO,
  applyChange,
  planChange,
} from '@/features/pipeline/document-change'
import type { DocumentChange } from '@/features/pipeline/document-change'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createGroupStep,
  createPipeline,
  createSharpStep,
} from '@/features/pipeline/pipeline'

describe('clipping a step to the step below it (masks decision 14)', () => {
  it('clips a step, and undo takes it back', () => {
    const base = createPixelLayerStep()
    const blur = createSharpStep('blur', {})
    const pipeline = createPipeline(canvasOfSize(10, 10), [base, blur])
    const change: DocumentChange = {
      type: 'set-clipped',
      stepId: blur.id,
      clipped: true,
    }

    const planned = planChange(pipeline, change)

    expect(planned?.pipeline.steps[1]).toMatchObject({ clipped: true })
    expect(planned?.patch.inverse).toEqual({
      type: 'set-clipped',
      stepId: blur.id,
      clipped: false,
    })
    expect(
      applyChange(
        planned?.pipeline ?? pipeline,
        planned?.patch.inverse ?? change,
      ),
    ).toEqual(pipeline)
  })

  it('takes the clip away, leaving no clipped field', () => {
    const base = createPixelLayerStep()
    const blur = { ...createSharpStep('blur', {}), clipped: true as const }
    const pipeline = createPipeline(canvasOfSize(10, 10), [base, blur])

    const next = applyChange(pipeline, {
      type: 'set-clipped',
      stepId: blur.id,
      clipped: false,
    })

    expect(next.steps[1]).not.toHaveProperty('clipped')
  })

  it('records nothing when the step is already as asked', () => {
    const base = createPixelLayerStep()
    const blur = createSharpStep('blur', {})
    const pipeline = createPipeline(canvasOfSize(10, 10), [base, blur])

    expect(
      planChange(pipeline, {
        type: 'set-clipped',
        stepId: blur.id,
        clipped: false,
      }),
    ).toBeNull()
  })

  it('refuses to clip the lowest step of the pipeline or of a group', () => {
    const first = createPixelLayerStep()
    const inside = createSharpStep('blur', {})
    const group = createGroupStep([inside])
    const pipeline = createPipeline(canvasOfSize(10, 10), [first, group])

    expect(() =>
      applyChange(pipeline, {
        type: 'set-clipped',
        stepId: first.id,
        clipped: true,
      }),
    ).toThrow(NOTHING_TO_CLIP_TO)
    expect(() =>
      applyChange(pipeline, {
        type: 'set-clipped',
        stepId: inside.id,
        clipped: true,
      }),
    ).toThrow(NOTHING_TO_CLIP_TO)
    expect(
      applyChange(pipeline, {
        type: 'set-clipped',
        stepId: group.id,
        clipped: true,
      }).steps[1],
    ).toMatchObject({ clipped: true })
  })
})
