import { describe, expect, it } from 'vitest'

import { createLutStep } from '@/features/luts/lut-step'
import { applyChange, planChange } from '@/features/pipeline/document-change'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { pipelineOf } from '@/test/pipelines'

const STEP = createLutStep()
const PIPELINE = pipelineOf(STEP)

function undone(change: Parameters<typeof planChange>[1]) {
  const planned = planChange(PIPELINE, change)
  if (planned === null) throw new Error('The change did nothing.')
  return {
    after: planned.pipeline.steps[0],
    back: applyChange(planned.pipeline, planned.patch.inverse),
  }
}

describe('changing a LUT step (LUT decisions 5 and 8)', () => {
  it('sets its LUT and input as one change that undo takes back', () => {
    const { after, back } = undone({
      type: 'set-lut',
      stepId: STEP.id,
      lutId: 'film',
      input: 'linear',
    })

    expect(after).toEqual({ ...STEP, lutId: 'film', input: 'linear' })
    expect(back).toEqual(PIPELINE)
  })

  it('takes the LUT away again with null', () => {
    const chosen = pipelineOf({ ...STEP, lutId: 'film' })
    const change = {
      type: 'set-lut',
      stepId: STEP.id,
      lutId: null,
      input: 'srgb',
    } as const

    expect(applyChange(chosen, change)).toEqual(PIPELINE)
  })

  it('records nothing when nothing changes', () => {
    const change = {
      type: 'set-lut',
      stepId: STEP.id,
      lutId: null,
      input: 'srgb',
    } as const

    expect(planChange(PIPELINE, change)).toBeNull()
  })

  it('takes a blend, whose opacity is its strength', () => {
    const blend = { mode: 'normal', opacity: 60 } as const
    const { after, back } = undone({
      type: 'set-blend',
      stepId: STEP.id,
      blend,
    })

    expect(after).toEqual({ ...STEP, blend })
    expect(back).toEqual(PIPELINE)
  })

  it('is refused on any other kind of step', () => {
    const flip = createSharpStep('flip')
    expect(() =>
      applyChange(pipelineOf(flip), {
        type: 'set-lut',
        stepId: flip.id,
        lutId: 'film',
        input: 'srgb',
      }),
    ).toThrow()
  })
})
