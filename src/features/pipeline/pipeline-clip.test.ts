import { describe, expect, it } from 'vitest'

import { REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  CLIP_SPAN,
  MASKED_SPAN,
  createGroupStep,
  createSharpStep,
  openedPlanSteps,
  planSteps,
} from '@/features/pipeline/pipeline'

function clipped<Step extends object>(step: Step): Step & { clipped: true } {
  return { ...step, clipped: true }
}

describe('clipping masks as the planner sees them (masks decision 14)', () => {
  it('gathers the steps clipped in a row to the layer below them into one clip span', () => {
    const base = createPixelLayerStep()
    const top = clipped(createPixelLayerStep())
    const blur = clipped(createSharpStep('blur', {}))
    const after = createSharpStep('negate', {})

    expect(planSteps({ steps: [base, top, blur, after] })).toEqual([
      {
        kind: CLIP_SPAN,
        id: base.id,
        enabled: true,
        base: [base],
        steps: [top, blur],
      },
      after,
    ])
    expect(
      openedPlanSteps(planSteps({ steps: [base, top, blur, after] })),
    ).toEqual([base, top, blur, after])
  })

  it('clips nothing when no step is below, and switches the clipped steps off with their base', () => {
    const first = clipped(createPixelLayerStep())
    const base = { ...createPixelLayerStep(), enabled: false }
    const top = clipped(createPixelLayerStep())

    expect(planSteps({ steps: [first, base, top] })).toEqual([
      first,
      { ...base },
      { ...top, enabled: false },
    ])
  })

  it('follows the mask of a base that is not a layer, and changes nothing when it has none', () => {
    const masked = {
      ...createSharpStep('blur', {}),
      mask: asStepMask(REVEAL_ALL),
    }
    const bare = createSharpStep('negate', {})
    const top = clipped(createPixelLayerStep())
    const other = clipped(createPixelLayerStep())

    expect(planSteps({ steps: [masked, top, bare, other] })).toEqual([
      masked,
      {
        kind: MASKED_SPAN,
        id: `${masked.id}:clip`,
        enabled: true,
        mask: masked.mask,
        steps: [top],
      },
      bare,
      other,
    ])
  })

  it('clips to a group below as a whole, and clips inside a group to a layer in it', () => {
    const inside = createPixelLayerStep()
    const insideTop = clipped(createPixelLayerStep())
    const group = createGroupStep([inside, insideTop])
    const top = clipped(createPixelLayerStep())

    expect(planSteps({ steps: [group, top] })).toEqual([
      {
        kind: CLIP_SPAN,
        id: group.id,
        enabled: true,
        base: [
          {
            kind: CLIP_SPAN,
            id: inside.id,
            enabled: true,
            base: [inside],
            steps: [insideTop],
          },
        ],
        steps: [top],
      },
    ])
  })
})
