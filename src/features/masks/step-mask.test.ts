import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import type { StepMask } from '@/features/masks/mask'
import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  InvalidChangeError,
  applyChange,
  planChange,
} from '@/features/pipeline/document-change'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createDocumentLayerStep,
  createWorkflowLayerStep,
} from '@/features/pipeline/used-layer-kinds'
import {
  PipelineSchema,
  createAiStep,
  createEmbeddedDocumentStep,
  createGroupStep,
  createMaskLayerStep,
  createPipeline,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import {
  remapStepSources,
  stepOperandSourceIds,
} from '@/features/pipeline/image-operands'

const SOURCE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10'
const OTHER = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a12'
const CANVAS = canvasOfSize(20, 10)

const LEFT: StepMask = {
  density: 100,
  enabled: true,
  pinned: false,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [10, 10] },
    },
  ],
}

function everyKind(): PipelineStep[] {
  return [
    createSharpStep('blur', { sigma: 2 }),
    createAiStep({
      tool: AiToolId.Upscale,
      settings: { model: 'm', scale: 2, iterations: 1, tta: false },
    }),
    createPixelLayerStep(),
    createDocumentLayerStep('2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a13'),
    createWorkflowLayerStep('2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a14', undefined),
    createGroupStep([]),
    createEmbeddedDocumentStep([]),
  ]
}

describe('a mask on any step (masks decisions 3, 5 and 7)', () => {
  it('is a setting every step but a mask layer can have, with its switch and pin', () => {
    const steps = everyKind().map((step) => ({ ...step, mask: LEFT }))

    expect(PipelineSchema.safeParse({ canvas: CANVAS, steps }).success).toBe(
      true,
    )
    expect(
      PipelineSchema.safeParse({
        canvas: CANVAS,
        steps: [{ ...createMaskLayerStep(LEFT), mask: { ...LEFT } }],
      }).success,
    ).toBe(false)
  })

  it('is set, switched off, pinned and taken away, each as one change that undo takes back', () => {
    for (const step of everyKind()) {
      const pipeline = createPipeline(CANVAS, [step])
      for (const mask of [
        LEFT,
        { ...LEFT, enabled: false },
        { ...LEFT, pinned: true },
      ]) {
        const planned = planChange(pipeline, {
          type: 'set-mask',
          stepId: step.id,
          mask,
        })
        expect(planned?.pipeline.steps[0]).toMatchObject({ mask })
        expect(planned?.patch.inverse).toEqual({
          type: 'set-mask',
          stepId: step.id,
          mask: null,
        })
      }
      const masked = applyChange(pipeline, {
        type: 'set-mask',
        stepId: step.id,
        mask: LEFT,
      })
      const removed = applyChange(masked, {
        type: 'set-mask',
        stepId: step.id,
        mask: null,
      })
      expect(removed.steps[0]).not.toHaveProperty('mask')
      expect(removed).toEqual(PipelineSchema.parse(pipeline))
    }
  })

  it("sets a mask layer's own mask, which has no switch or pin of its own", () => {
    const layer = createMaskLayerStep({ density: 100, steps: [] })
    const pipeline = createPipeline(CANVAS, [layer])

    const set = applyChange(pipeline, {
      type: 'set-mask',
      stepId: layer.id,
      mask: LEFT,
    })

    expect(set.steps[0]).toEqual({
      ...layer,
      mask: { density: 100, steps: LEFT.steps },
    })
    expect(() =>
      applyChange(pipeline, {
        type: 'set-mask',
        stepId: layer.id,
        mask: { ...LEFT, enabled: false },
      }),
    ).toThrow(InvalidChangeError)
    expect(() =>
      applyChange(pipeline, {
        type: 'set-mask',
        stepId: layer.id,
        mask: { ...LEFT, pinned: true },
      }),
    ).toThrow(InvalidChangeError)
  })

  it("names the library images a step's mask uses, inside containers too, and renames them", () => {
    const imageMask: StepMask = {
      ...LEFT,
      steps: [
        {
          op: 'image',
          mode: 'add',
          strength: 100,
          image: {
            sourceId: SOURCE,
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
    const blur = { ...createSharpStep('blur'), mask: imageMask }
    const group = { ...createGroupStep([blur]), mask: imageMask }

    expect(stepOperandSourceIds(blur)).toEqual([SOURCE])
    expect(stepOperandSourceIds(group)).toEqual([SOURCE])
    expect(
      stepOperandSourceIds(remapStepSources(blur, new Map([[SOURCE, OTHER]]))),
    ).toEqual([OTHER])
  })
})
