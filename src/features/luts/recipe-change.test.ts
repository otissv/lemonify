import { describe, expect, it } from 'vitest'

import { createLutStep } from '@/features/luts/lut-step'
import {
  RecipeChangeSchema,
  applyRecipeChange,
  planRecipeChange,
  recipePipeline,
} from '@/features/luts/recipe-change'
import { REVEAL_ALL } from '@/features/masks/mask'
import type { DocumentChange } from '@/features/pipeline/document-change'
import { InvalidChangeError } from '@/features/pipeline/document-change'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createGroupStep, createSharpStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'

function add(step: PipelineStep): DocumentChange {
  return { type: 'add-step', step, index: 0 }
}

describe('a change to a recipe', () => {
  it('adds a colour step, and its inverse takes it away', () => {
    const start = recipePipeline([createLutStep('warm')])
    const step = createSharpStep('modulate', { saturation: 1.2 })

    const planned = planRecipeChange(start, add(step))

    expect(planned?.pipeline.steps.map(({ id }) => id)).toEqual([
      step.id,
      start.steps[0]?.id,
    ])
    if (planned === null) throw new Error('Nothing changed.')
    expect(
      applyRecipeChange(planned.pipeline, planned.patch.inverse).steps,
    ).toEqual(start.steps)
  })

  it('is nothing when the recipe stays as it was', () => {
    const step = createSharpStep('negate')
    const same = {
      type: 'set-enabled',
      stepId: step.id,
      enabled: true,
    } as const
    expect(planRecipeChange(recipePipeline([step]), same)).toBeNull()
  })

  it.each([
    ['a blur', createSharpStep('blur')],
    ['a blur that is off', { ...createSharpStep('blur'), enabled: false }],
    ['an image', createPixelLayerStep('s1')],
    ['a blur in a group', createGroupStep([createSharpStep('blur')])],
    [
      'a masked step, even with its mask off',
      {
        ...createSharpStep('negate'),
        mask: { ...REVEAL_ALL, enabled: false, pinned: false },
      },
    ],
  ])('refuses %s, which a LUT cannot hold', (_name, step) => {
    expect(() => planRecipeChange(recipePipeline([]), add(step))).toThrow(
      InvalidChangeError,
    )
  })

  it('refuses a clipped step', () => {
    const [below, above] = [createSharpStep('negate'), createSharpStep('gamma')]
    const change = { type: 'set-clipped', stepId: above.id, clipped: true }
    const parsed = RecipeChangeSchema.safeParse(change)
    expect(parsed.success).toBe(false)
    expect(() =>
      applyRecipeChange(recipePipeline([below, above]), {
        type: 'set-clipped',
        stepId: above.id,
        clipped: true,
      }),
    ).toThrow(InvalidChangeError)
  })

  it('refuses a change that is about a picture', () => {
    const { canvas } = recipePipeline([])
    expect(
      RecipeChangeSchema.safeParse({ type: 'set-canvas', canvas }).success,
    ).toBe(false)
    expect(() =>
      planRecipeChange(recipePipeline([]), { type: 'set-canvas', canvas }),
    ).toThrow(InvalidChangeError)
  })
})
