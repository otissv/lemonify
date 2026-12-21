import { describe, expect, it } from 'vitest'
import { TEST_CANVAS } from '@/test/pipelines'

import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import {
  INPUT_LAYER_KIND,
  LAYER_KINDS,
  createPixelLayerStep,
  createInputLayerStep,
  isInputLayer,
} from '@/features/pipeline/layer-kinds'
import { layerNames } from '@/features/pipeline/layer-names'
import {
  PipelineSchema,
  createGroupStep,
  createEmbeddedDocumentStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import {
  DocumentPipelineSchema,
  WorkflowPipelineSchema,
  inputLayerCount,
} from '@/features/pipeline/input-layer-rules'
import {
  InvalidChangeError,
  applyChange,
} from '@/features/pipeline/document-change'
import { pipelineOf } from '@/test/pipelines'

const NO_NAMES = layerNames({ documents: [], workflows: [], sources: [] })

describe('the input layer', () => {
  const kind = LAYER_KINDS[INPUT_LAYER_KIND]

  it('is a layer kind of its own, called the input layer', () => {
    expect(INPUT_LAYER_KIND).toBe('input-layer')
    expect(kind.title).toBe('Input layer')
    expect(isInputLayer(createInputLayerStep())).toBe(true)
    expect(isInputLayer(createPixelLayerStep())).toBe(false)
  })

  it('starts on, with the default placement and no image of its own', () => {
    const step = createInputLayerStep()

    expect(step).toMatchObject({
      kind: INPUT_LAYER_KIND,
      enabled: true,
      ...DEFAULT_LAYER_SETTINGS,
    })
    expect(step).not.toHaveProperty('sourceId')
    expect(kind.sourceIds(step)).toEqual([])
    expect(kind.withImage).toBeUndefined()
    expect(kind.uses(step)).toBeUndefined()
    expect(kind.problem(step)).toBeUndefined()
  })

  it('refuses an image of its own', () => {
    const changed = { ...createInputLayerStep(), sourceId: 'src-1' }

    expect(PipelineSchema.safeParse(pipelineOf(changed)).success).toBe(false)
  })

  it('is on in a workflow, and nothing around it is off', () => {
    const offMessage =
      'The input layer cannot be switched off: each input image goes in it.'
    const off = { ...createInputLayerStep(), enabled: false }
    const underOff = {
      ...createGroupStep([createInputLayerStep()]),
      enabled: false,
    }

    expect(
      WorkflowPipelineSchema.safeParse(pipelineOf(createInputLayerStep()))
        .success,
    ).toBe(true)
    for (const step of [off, underOff]) {
      const refused = WorkflowPipelineSchema.safeParse(pipelineOf(step))
      expect(refused.error?.issues[0]?.message).toBe(offMessage)
    }
  })

  it('draws nothing on its own: each input image is put in it when a workflow is drawn', async () => {
    const plan = await kind.plan(
      createInputLayerStep(),
      () => Promise.resolve(undefined),
      TEST_CANVAS,
    )

    expect(plan).toEqual({ state: 'empty' })
  })

  it('says in its row that each input image goes in it', () => {
    expect(kind.display(createInputLayerStep(), NO_NAMES)).toEqual({
      text: 'Each input image goes here',
      problem: false,
    })
  })
})

describe('where an input layer can be', () => {
  it('is counted at any depth of groups and embedded document layers', () => {
    const nested = createEmbeddedDocumentStep([
      createGroupStep([createInputLayerStep()]),
    ])

    expect(inputLayerCount(pipelineOf(nested))).toBe(1)
    expect(
      inputLayerCount(
        pipelineOf(createInputLayerStep(), createInputLayerStep()),
      ),
    ).toBe(2)
    expect(inputLayerCount(pipelineOf(createPixelLayerStep()))).toBe(0)
  })

  it('is never in a document', () => {
    const nested = createGroupStep([createInputLayerStep()])

    expect(
      DocumentPipelineSchema.safeParse(pipelineOf(createPixelLayerStep()))
        .success,
    ).toBe(true)
    const refused = DocumentPipelineSchema.safeParse(pipelineOf(nested))
    expect(refused.success).toBe(false)
    expect(refused.error?.issues[0]?.message).toBe(
      'Only a workflow has an input layer.',
    )
  })
})

describe('changes to a pipeline with an input layer', () => {
  const input = createInputLayerStep()
  const blur = createSharpStep('blur')

  function refused(
    pipeline: ReturnType<typeof pipelineOf>,
    change: Parameters<typeof applyChange>[1],
  ): string {
    try {
      applyChange(pipeline, change)
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidChangeError)
      return error instanceof Error ? error.message : ''
    }
    throw new Error('the change was allowed')
  }

  it('refuses removing it, or a group or embedded document layer that holds it', () => {
    const group = createGroupStep([input])
    const embedded = createEmbeddedDocumentStep([
      createGroupStep([createInputLayerStep()]),
    ])
    const removedMessage =
      'The input layer cannot be removed: each input image goes in it.'

    expect(
      refused(pipelineOf(input, blur), {
        type: 'remove-step',
        stepId: input.id,
      }),
    ).toBe(removedMessage)
    expect(
      refused(pipelineOf(group), { type: 'remove-step', stepId: group.id }),
    ).toBe(removedMessage)
    expect(
      refused(pipelineOf(embedded), {
        type: 'remove-step',
        stepId: embedded.id,
      }),
    ).toBe(removedMessage)
  })

  it('refuses switching it off, or a group or embedded document layer that holds it', () => {
    const group = createGroupStep([input])
    const offMessage =
      'The input layer cannot be switched off: each input image goes in it.'

    expect(
      refused(pipelineOf(input), {
        type: 'set-enabled',
        stepId: input.id,
        enabled: false,
      }),
    ).toBe(offMessage)
    expect(
      refused(pipelineOf(group), {
        type: 'set-enabled',
        stepId: group.id,
        enabled: false,
      }),
    ).toBe(offMessage)
  })

  it('refuses a second input layer, and one in a pipeline that has none', () => {
    const second = createInputLayerStep()

    expect(
      refused(pipelineOf(input), { type: 'add-step', step: second, index: 1 }),
    ).toBe('A workflow has exactly one input layer.')
    expect(
      refused(pipelineOf(blur), { type: 'add-step', step: second, index: 0 }),
    ).toBe('Only a workflow has an input layer.')
  })

  it('refuses giving it an image of its own', () => {
    expect(
      refused(pipelineOf(input), {
        type: 'set-image',
        stepId: input.id,
        sourceId: 'src-1',
      }),
    ).toBe('That step does not have those settings.')
  })

  it('moves it, into and out of groups, places it and renames it', () => {
    const group = createGroupStep([blur])
    let pipeline = pipelineOf(input, group)

    pipeline = applyChange(pipeline, {
      type: 'move-step',
      stepId: input.id,
      to: 1,
      parentId: group.id,
    })
    pipeline = applyChange(pipeline, {
      type: 'set-layer',
      stepId: input.id,
      settings: { ...DEFAULT_LAYER_SETTINGS, opacity: 50 },
    })
    pipeline = applyChange(pipeline, {
      type: 'rename-step',
      stepId: input.id,
      name: 'Photo',
    })

    expect(pipeline.steps).toEqual([
      { ...group, steps: [blur, { ...input, opacity: 50, name: 'Photo' }] },
    ])
    expect(inputLayerCount(pipeline)).toBe(1)
  })

  it('switches a group that holds it back on, and ungroups it', () => {
    const group = createGroupStep([input, blur])
    const pipeline = applyChange(pipelineOf(group), {
      type: 'ungroup',
      stepId: group.id,
    })

    expect(pipeline.steps).toEqual([input, blur])
    expect(
      applyChange(pipelineOf(group), {
        type: 'set-enabled',
        stepId: group.id,
        enabled: true,
      }).steps,
    ).toEqual([group])
  })
})
