import { describe, expect, it } from 'vitest'

import { StepViewPart } from '@/features/overlay/step-view'
import { createSharpStep, planSteps } from '@/features/pipeline/pipeline'
import { DOCUMENT_ID, documentView } from '@/test/document-fixtures'

import { shownPicture } from './shown-picture'

const BLUR = createSharpStep('blur', { sigma: 1 })
const EXTRACT = createSharpStep('extract', {
  left: 0,
  top: 0,
  width: 5,
  height: 5,
})
const FLIP = createSharpStep('flip', {})
const { pipeline } = documentView([BLUR, EXTRACT, FLIP], DOCUMENT_ID)

describe('the picture the canvas shows, as the browser plans it', () => {
  it('is the whole pipeline on its canvas when no step picture is shown', () => {
    expect(shownPicture(pipeline, undefined)).toEqual({
      canvas: pipeline.canvas,
      steps: planSteps(pipeline),
    })
  })

  it('stops before a step whose tool draws on the picture before it', () => {
    const shown = shownPicture(pipeline, {
      stepId: EXTRACT.id,
      part: StepViewPart.Tool,
    })

    expect(shown?.steps.map((step) => step.id)).toEqual([
      pipeline.steps[0]?.id,
      BLUR.id,
    ])
  })

  it('stops after the step for its Output', () => {
    const shown = shownPicture(pipeline, {
      stepId: EXTRACT.id,
      part: StepViewPart.Output,
    })

    expect(shown?.steps.map((step) => step.id)).toEqual([
      pipeline.steps[0]?.id,
      BLUR.id,
      EXTRACT.id,
    ])
    expect(shown?.canvas).toEqual(pipeline.canvas)
  })

  it('is nothing for a step that is gone', () => {
    expect(
      shownPicture(pipeline, { stepId: 'gone', part: StepViewPart.Output }),
    ).toBeUndefined()
  })
})
