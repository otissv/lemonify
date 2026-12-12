import { describe, expect, it } from 'vitest'

import {
  NO_PORTRAIT_FOCUS_IN_WORKFLOWS,
  WorkflowPipelineSchema,
} from '@/features/pipeline/input-layer-rules'
import { createInputLayerStep } from '@/features/pipeline/layer-kinds'
import { createGroupStep, createSharpStep } from '@/features/pipeline/pipeline'
import { CopyTarget, copyStepsInto } from '@/features/pipeline/step-kinds'
import { createPortraitFocusStep } from '@/features/portrait-focus/portrait-focus'
import { TEST_CANVAS } from '@/test/pipelines'

const KEEP_IMAGES = { layerImage: () => undefined }

describe('Portrait focus is not offered in workflows (AI tools decision 29)', () => {
  it('is refused in a workflow, at any depth of groups', () => {
    const parsed = WorkflowPipelineSchema.safeParse({
      canvas: TEST_CANVAS,
      steps: [
        createInputLayerStep(),
        createGroupStep([createPortraitFocusStep()]),
      ],
    })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.message).toBe(
      NO_PORTRAIT_FOCUS_IN_WORKFLOWS,
    )
  })

  it('is left behind when a document is copied into a workflow, and kept in a copied document', () => {
    const flip = createSharpStep('flip')
    const focus = {
      ...createPortraitFocusStep(),
      depth: { digest: 'd'.repeat(64), from: 'a'.repeat(64) },
    }
    const steps = [flip, createGroupStep([focus])]

    const intoWorkflow = copyStepsInto(steps, {
      target: CopyTarget.Workflow,
      ...KEEP_IMAGES,
    })
    expect(intoWorkflow).toMatchObject([
      { kind: 'sharp' },
      { kind: 'group', steps: [] },
    ])

    const intoDocument = copyStepsInto(steps, {
      target: CopyTarget.Document,
      ...KEEP_IMAGES,
    })
    expect(intoDocument[1]).toMatchObject({
      steps: [{ kind: 'portrait-focus', depth: focus.depth }],
    })
    expect(JSON.stringify(intoDocument)).not.toContain(focus.id)
  })
})
