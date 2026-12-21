import { describe, expect, it } from 'vitest'

import type { Mask } from '@/features/masks/mask'
import {
  remapStepSources,
  stepOperandSourceIds,
} from '@/features/pipeline/image-operands'
import {
  PipelineSchema,
  createEmbeddedDocumentStep,
  createGroupStep,
  createMaskLayerStep,
} from '@/features/pipeline/pipeline'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { CopyTarget, copyStepInto } from '@/features/pipeline/step-kinds'

const SOURCE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10'
const OTHER = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a12'
const HEAD = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a11'

const MASK: Mask = {
  density: 100,
  painting: { head: HEAD, count: 2 },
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
    { op: 'painting' },
    { op: 'invert' },
  ],
}

const CONTEXT = { layerImage: () => undefined }

describe('the mask layer step (masks decision 2)', () => {
  it('goes anywhere a step goes: at the top, in a group and in an embedded document layer', () => {
    const steps = [
      createMaskLayerStep(MASK),
      createGroupStep([createMaskLayerStep(MASK)]),
      createEmbeddedDocumentStep([createMaskLayerStep(MASK)]),
    ]

    expect(
      PipelineSchema.safeParse({ canvas: canvasOfSize(10, 10), steps }).success,
    ).toBe(true)
  })

  it('refuses a bad mask, naming the field', () => {
    const step = {
      ...createMaskLayerStep(MASK),
      mask: { ...MASK, density: 200 },
    }
    const parsed = PipelineSchema.safeParse({
      canvas: canvasOfSize(10, 10),
      steps: [step],
    })

    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.path).toEqual([
      'steps',
      0,
      'mask',
      'density',
    ])
  })

  it("names the library images its mask uses, so they are checked as the owner's and kept, and renames them", () => {
    const step = createMaskLayerStep(MASK)

    expect(stepOperandSourceIds(step)).toEqual([SOURCE])
    const renamed = remapStepSources(step, new Map([[SOURCE, OTHER]]))
    expect(stepOperandSourceIds(renamed)).toEqual([OTHER])
  })

  it('is copied into a document as it is, and into a workflow without its painting, which only a document can have', () => {
    const step = createMaskLayerStep(MASK)

    const intoDocument = copyStepInto(step, {
      ...CONTEXT,
      target: CopyTarget.Document,
    })
    const intoWorkflow = copyStepInto(step, {
      ...CONTEXT,
      target: CopyTarget.Workflow,
    })

    expect(intoDocument).toEqual({ ...step, id: intoDocument.id })
    expect(intoDocument.id).not.toBe(step.id)
    expect(intoWorkflow).toEqual({
      ...step,
      id: intoWorkflow.id,
      mask: { density: 100, steps: [MASK.steps[0], { op: 'invert' }] },
    })
  })
})
