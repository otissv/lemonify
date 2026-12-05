import { describe, expect, it } from 'vitest'

import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  INPUT_LAYER_KIND,
  createPixelLayerStep,
  createInputLayerStep,
} from '@/features/pipeline/layer-kinds'
import {
  PipelineSchema,
  createAiStep,
  createEmbeddedDocumentStep,
  createGroupStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import { AiToolId } from '@/features/ai/ai-tools'
import {
  DEFAULT_WORKFLOW_CANVAS,
  CanvasSize,
  WorkflowDefinitionSchema,
  WorkflowSchema,
  createWorkflow,
  nextWorkflowName,
  workflowNameProblem,
  workflowSourceIds,
} from '@/features/workflows/workflow'
import type { Workflow } from '@/features/workflows/workflow'

function workflow(name: string): Workflow {
  return createWorkflow(name)
}

describe('nextWorkflowName', () => {
  it('suggests Workflow 1 when there are none', () => {
    expect(nextWorkflowName([])).toBe('Workflow 1')
  })

  it('numbers after the highest existing number', () => {
    expect(nextWorkflowName([workflow('Workflow 2')])).toBe('Workflow 3')
  })

  it('ignores custom names when numbering', () => {
    expect(nextWorkflowName([workflow('Sharpen photos')])).toBe('Workflow 2')
  })
})

describe('workflowNameProblem', () => {
  it('accepts a new name', () => {
    expect(workflowNameProblem('Sharpen photos', [])).toBeNull()
  })

  it('rejects a blank name', () => {
    expect(workflowNameProblem('   ', [])).toBe('Enter a name.')
  })

  it('rejects a name longer than the limit', () => {
    expect(workflowNameProblem('a'.repeat(81), [])).toBe(
      'Use 80 characters or fewer.',
    )
  })

  it('rejects a name already in use, ignoring case and spaces', () => {
    expect(
      workflowNameProblem('  sharpen PHOTOS ', [workflow('Sharpen photos')]),
    ).toBe('A workflow with this name already exists.')
  })
})

describe('createWorkflow', () => {
  it('creates a valid workflow with the trimmed name and a UUID', () => {
    const created = createWorkflow('  Sharpen photos  ')

    expect(WorkflowSchema.parse(created)).toEqual(created)
    expect(created.name).toBe('Sharpen photos')
  })

  it('gives every workflow a different id', () => {
    expect(createWorkflow('A').id).not.toBe(createWorkflow('B').id)
  })
})

describe('WorkflowSchema', () => {
  it('holds a pipeline with its canvas, the images it runs on and its output settings', () => {
    const created = createWorkflow('Test')

    expect(Object.keys(created).sort()).toEqual([
      'canvasSize',
      'id',
      'inputs',
      'name',
      'output',
      'pipeline',
    ])
    expect(created.pipeline.canvas).toEqual(DEFAULT_WORKFLOW_CANVAS)
    expect(created.inputs).toEqual([])
    expect(created.output).toMatchObject({ widths: [], suffix: '' })
  })

  it('starts with its input layer, where each input image goes, and no other step', () => {
    const [input, ...rest] = createWorkflow('Test').pipeline.steps

    expect(rest).toEqual([])
    expect(input).toMatchObject({ kind: INPUT_LAYER_KIND, enabled: true })
  })

  it('has exactly one input layer, at any depth of its groups and embedded document layers', () => {
    const { id: _id, name: _name, ...created } = createWorkflow('Test')
    const withSteps = (steps: unknown[]) =>
      WorkflowDefinitionSchema.safeParse({
        ...created,
        pipeline: { ...created.pipeline, steps },
      })

    const none = withSteps([createPixelLayerStep()])
    expect(none.success).toBe(false)
    expect(none.error?.issues[0]?.message).toBe(
      'A workflow has exactly one input layer.',
    )
    expect(
      withSteps([createInputLayerStep(), createInputLayerStep()]).success,
    ).toBe(false)
    expect(
      withSteps([
        createEmbeddedDocumentStep([createGroupStep([createInputLayerStep()])]),
        createPixelLayerStep('logo'),
      ]).success,
    ).toBe(true)
  })

  it('has no graph, no positions and no Input or Output step', () => {
    const created = createWorkflow('Test')

    expect(created).not.toHaveProperty('nodes')
    expect(created).not.toHaveProperty('edges')
    expect(JSON.stringify(created)).not.toMatch(
      /"position"|"kind":"(input|output)"/,
    )
  })

  it('refuses a graph, which is how workflows used to be stored', () => {
    const { pipeline: _pipeline, ...rest } = createWorkflow('Test')
    expect(
      WorkflowSchema.safeParse({ ...rest, nodes: [], edges: [] }).success,
    ).toBe(false)
  })

  it('refuses an unknown Sharp op, and composite, which pixel layers replace', () => {
    for (const op of ['explode', 'composite']) {
      const created = createWorkflow('Test')
      const broken = {
        ...created,
        pipeline: {
          ...created.pipeline,
          steps: [...created.pipeline.steps, createSharpStep(op)],
        },
      }
      expect(WorkflowSchema.safeParse(broken).success, op).toBe(false)
    }
  })

  it('refuses an AI step that names no known tool', () => {
    const created = createWorkflow('Test')
    const broken = {
      ...created,
      pipeline: {
        ...created.pipeline,
        steps: [
          ...created.pipeline.steps,
          {
            id: crypto.randomUUID(),
            kind: 'ai',
            tool: 'sky-select',
            settings: {},
            enabled: true,
          },
        ],
      },
    }

    expect(WorkflowSchema.safeParse(broken).success).toBe(false)
  })

  it('takes the steps a document takes, groups and embedded document layers too', () => {
    const { id: _id, name: _name, ...created } = createWorkflow('Test')
    const definition = WorkflowDefinitionSchema.parse({
      ...created,
      pipeline: {
        ...created.pipeline,
        steps: [
          ...created.pipeline.steps,
          createSharpStep('blur', { sigma: 2 }),
          createAiStep({
            tool: AiToolId.Upscale,
            settings: { model: 'm', scale: 4, iterations: 1, tta: false },
          }),
        ],
      },
    })

    expect(PipelineSchema.safeParse(definition.pipeline).success).toBe(true)
    expect(definition.pipeline.steps).toHaveLength(3)
  })

  it('refuses a pipeline with no canvas', () => {
    const created = createWorkflow('Test')
    const { canvas: _canvas, ...pipeline } = created.pipeline
    expect(WorkflowSchema.safeParse({ ...created, pipeline }).success).toBe(
      false,
    )
  })

  it('refuses the same input image twice', () => {
    const created = createWorkflow('Test')
    expect(
      WorkflowSchema.safeParse({ ...created, inputs: ['a', 'a'] }).success,
    ).toBe(false)
    expect(
      WorkflowSchema.safeParse({ ...created, inputs: ['a', 'b'] }).success,
    ).toBe(true)
  })

  it('refuses an input that is not an id', () => {
    const created = createWorkflow('Test')
    expect(WorkflowSchema.safeParse({ ...created, inputs: [''] }).success).toBe(
      false,
    )
  })
})

describe('createWorkflow canvas', () => {
  it('takes the canvas it is given', () => {
    const canvas = canvasOfSize(640, 480)
    expect(createWorkflow('Test', canvas).pipeline.canvas).toEqual(canvas)
  })
})

describe('CanvasSize', () => {
  it('is each input image’s own size, or the size set on the canvas', () => {
    expect(Object.values(CanvasSize)).toEqual(['match-input', 'fixed'])
  })

  it('matches each input image for a new workflow', () => {
    expect(createWorkflow('Test').canvasSize).toBe(CanvasSize.MatchInput)
  })
})

describe('workflowSourceIds', () => {
  it('lists the input images, then the images the pipeline draws at any depth, each once', () => {
    const base = createWorkflow('Flow')
    const definition = {
      ...base,
      inputs: ['in-1', 'shared'],
      pipeline: {
        ...base.pipeline,
        steps: [
          ...base.pipeline.steps,
          createPixelLayerStep('shared'),
          createGroupStep([createPixelLayerStep('grouped')]),
          createEmbeddedDocumentStep([createPixelLayerStep('embedded')]),
        ],
      },
    }

    expect(workflowSourceIds(definition)).toEqual([
      'in-1',
      'shared',
      'grouped',
      'embedded',
    ])
  })

  it('is empty for a new workflow', () => {
    expect(workflowSourceIds(createWorkflow('Flow'))).toEqual([])
  })
})
