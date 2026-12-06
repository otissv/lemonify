import { describe, expect, it } from 'vitest'

import { asStepMask } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { applyChange, planChange } from '@/features/pipeline/document-change'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createPipeline, createSharpStep } from '@/features/pipeline/pipeline'

const STROKE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a21'
const EARLIER = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a22'
const MASK_IMAGE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a23'
const KEPT_IMAGE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a24'
const SHAPED: Mask = {
  density: 100,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [5, 5] },
    },
  ],
}
const WITH_IMAGE: Mask = {
  density: 100,
  steps: [
    {
      op: 'image',
      mode: 'add',
      strength: 100,
      image: {
        sourceId: MASK_IMAGE,
        channel: 'alpha',
        fit: 'inside',
        anchor: 'centre',
        x: 0,
        y: 0,
        scale: 100,
        rotation: 0,
      },
    },
  ],
}

function pipelineWith(step: ReturnType<typeof createPixelLayerStep>) {
  return createPipeline(canvasOfSize(10, 10), [step])
}

describe('Apply mask (masks decisions 13 and 15)', () => {
  it("adds the stroke to the layer's painting and takes the mask away, as one change undo takes back whole", () => {
    const layer = { ...createPixelLayerStep(), mask: asStepMask(SHAPED) }
    const pipeline = pipelineWith(layer)

    const planned = planChange(pipeline, {
      type: 'apply-mask',
      stepId: layer.id,
      strokeId: STROKE,
    })

    const { mask: _mask, ...unmasked } = layer
    expect(planned?.pipeline.steps[0]).toEqual({
      ...unmasked,
      painting: { head: STROKE, count: 1 },
    })
    expect(
      applyChange(
        planned?.pipeline ?? pipeline,
        planned?.patch.inverse ?? {
          type: 'apply-mask',
          stepId: layer.id,
          strokeId: STROKE,
        },
      ),
    ).toEqual(pipeline)
    expect(planned?.patch.forward).toEqual({
      type: 'restore-step',
      step: planned?.pipeline.steps[0],
    })
  })

  it("keeps the mask's library images with the painting, after those of masks applied before", () => {
    const layer = {
      ...createPixelLayerStep(),
      painting: { head: EARLIER, count: 2, sources: [KEPT_IMAGE] },
      mask: asStepMask(WITH_IMAGE, true),
    }

    const next = applyChange(pipelineWith(layer), {
      type: 'apply-mask',
      stepId: layer.id,
      strokeId: STROKE,
    })

    expect(next.steps[0]).toMatchObject({
      painting: { head: STROKE, count: 3, sources: [KEPT_IMAGE, MASK_IMAGE] },
    })
  })

  it('refuses a layer with no mask, and a step that is not a pixel layer', () => {
    const plain = createPixelLayerStep()
    const blur = {
      ...createSharpStep('blur', { sigma: 1 }),
      mask: asStepMask(SHAPED),
    }

    expect(() =>
      applyChange(pipelineWith(plain), {
        type: 'apply-mask',
        stepId: plain.id,
        strokeId: STROKE,
      }),
    ).toThrow('That layer has no mask to apply.')
    expect(() =>
      applyChange(createPipeline(canvasOfSize(10, 10), [blur]), {
        type: 'apply-mask',
        stepId: blur.id,
        strokeId: STROKE,
      }),
    ).toThrow(/pixel layer/i)
  })

  it("keeps the painting's strokes when a stroke is painted after", () => {
    const layer = {
      ...createPixelLayerStep(),
      painting: { head: EARLIER, count: 1, sources: [KEPT_IMAGE] },
    }

    const next = applyChange(pipelineWith(layer), {
      type: 'set-painting',
      stepId: layer.id,
      painting: { head: STROKE, count: 2, sources: [KEPT_IMAGE] },
    })

    expect(next.steps[0]).toMatchObject({ painting: { sources: [KEPT_IMAGE] } })
  })
})
