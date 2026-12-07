import { describe, expect, it } from 'vitest'

import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  InvalidChangeError,
  applyChange,
  planChange,
} from '@/features/pipeline/document-change'
import {
  createColourLayerStep,
  createGradientLayerStep,
} from '@/features/pipeline/fill-layer-kinds'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createPipeline } from '@/features/pipeline/pipeline'
import { resetStep } from '@/features/pipeline/step-reset'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { Pipeline } from '@/features/pipeline/pipeline'

const CANVAS = canvasOfSize(10, 10)
const RED = { colour: '#ff0000' }
const RADIAL = {
  type: 'radial' as const,
  from: [50, 50] as [number, number],
  to: [100, 100] as [number, number],
  stops: [
    { colour: '#ffffff', at: 0 },
    { colour: '#000000', at: 100 },
  ],
}

function withSteps(...steps: Pipeline['steps']): Pipeline {
  return createPipeline(CANVAS, steps)
}

describe("changing a fill layer's fill (fill layers to-do)", () => {
  it("sets a colour layer's colour as one change that undo takes back", () => {
    const step = createColourLayerStep()
    const before = withSteps(step)

    const planned = planChange(before, {
      type: 'set-fill',
      stepId: step.id,
      fill: RED,
    })

    expect(planned?.pipeline.steps[0]).toEqual({ ...step, fill: RED })
    expect(planned?.patch.inverse).toEqual({
      type: 'set-fill',
      stepId: step.id,
      fill: step.fill,
    })
    const undone = applyChange(
      planned?.pipeline ?? before,
      planned?.patch.inverse ?? {
        type: 'set-fill',
        stepId: step.id,
        fill: RED,
      },
    )
    expect(undone).toEqual(before)
  })

  it("sets a gradient layer's type, ends and stops together, keeping its placement", () => {
    const step = { ...createGradientLayerStep(), opacity: 30 }
    const changed = applyChange(withSteps(step), {
      type: 'set-fill',
      stepId: step.id,
      fill: RADIAL,
    })
    expect(changed.steps[0]).toEqual({ ...step, fill: RADIAL })
  })

  it('refuses a fill of the other kind, and a step that is not a fill layer', () => {
    const gradient = createGradientLayerStep()
    const colour = createColourLayerStep()
    const pixel = createPixelLayerStep()
    const pipeline = withSteps(gradient, colour, pixel)

    expect(() =>
      applyChange(pipeline, {
        type: 'set-fill',
        stepId: gradient.id,
        fill: RED,
      }),
    ).toThrow(InvalidChangeError)
    expect(() =>
      applyChange(pipeline, {
        type: 'set-fill',
        stepId: colour.id,
        fill: RADIAL,
      }),
    ).toThrow(InvalidChangeError)
    expect(() =>
      applyChange(pipeline, { type: 'set-fill', stepId: pixel.id, fill: RED }),
    ).toThrow(InvalidChangeError)
  })

  it('resets only its placement, keeping what it fills with, as a layer keeps its image', () => {
    const step = {
      ...createColourLayerStep({ colour: '#123456' }),
      opacity: 20,
      x: 5,
    }
    expect(resetStep(withSteps(step), step, {})).toEqual({
      ...step,
      ...DEFAULT_LAYER_SETTINGS,
    })
  })

  it('refuses a gradient whose ends are the same place', () => {
    const gradient = createGradientLayerStep()
    expect(() =>
      applyChange(withSteps(gradient), {
        type: 'set-fill',
        stepId: gradient.id,
        fill: { ...RADIAL, to: RADIAL.from },
      }),
    ).toThrow()
  })
})
