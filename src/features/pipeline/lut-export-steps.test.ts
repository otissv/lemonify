import { describe, expect, it } from 'vitest'

import { createLutStep } from '@/features/luts/lut-step'
import { asStepMask } from '@/features/masks/mask'
import { lutExportSteps } from '@/features/pipeline/lut-export-steps'
import { createGroupStep, createSharpStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { pipelineOf } from '@/test/pipelines'

const MASK = asStepMask({ density: 100, steps: [] })

function held(...steps: PipelineStep[]): string[] {
  return lutExportSteps(pipelineOf(...steps)).steps.map(({ id }) => id)
}

function leftOut(...steps: PipelineStep[]): string[] {
  return lutExportSteps(pipelineOf(...steps)).leftOut.map(
    ({ stepId }) => stepId,
  )
}

describe('the steps an exported LUT holds (LUT decision 1)', () => {
  it('are every colour step and LUT step, in pipeline order, inside groups too', () => {
    const negate = createSharpStep('negate')
    const tint = createSharpStep('tint', { colour: 'teal' })
    const lut = createLutStep('grade')
    const group = createGroupStep([tint, lut])

    expect(held(negate, group)).toEqual([negate.id, tint.id, lut.id])
    expect(leftOut(negate, group)).toEqual([])
  })

  it('leaves out and names what a LUT cannot hold', () => {
    const blur = createSharpStep('blur', { sigma: 3 })
    const masked = { ...createSharpStep('negate'), mask: MASK, name: 'Sky' }

    const { leftOut: listed } = lutExportSteps(pipelineOf(blur, masked))

    expect(listed).toEqual([
      {
        stepId: blur.id,
        name: 'Blur',
        reason: 'A LUT holds only colour changes.',
      },
      { stepId: masked.id, name: 'Sky', reason: 'It has a mask.' },
    ])
  })

  it('takes a step whose mask is switched off', () => {
    const step = {
      ...createSharpStep('negate'),
      mask: { ...MASK, enabled: false },
    }
    expect(held(step)).toEqual([step.id])
  })

  it('leaves out a masked or clipped group as one, and a clipped step', () => {
    const group = {
      ...createGroupStep([createSharpStep('negate')]),
      mask: MASK,
    }
    const clipped = { ...createSharpStep('negate'), clipped: true as const }
    const base = createSharpStep('gamma')

    expect(leftOut(group, base, clipped)).toEqual([group.id, clipped.id])
  })

  it('passes over what is switched off without listing it', () => {
    const off = { ...createSharpStep('blur'), enabled: false }
    const group = {
      ...createGroupStep([createSharpStep('negate')]),
      enabled: false,
    }
    expect(held(off, group)).toEqual([])
    expect(leftOut(off, group)).toEqual([])
  })
})
