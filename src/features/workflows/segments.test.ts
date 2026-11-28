import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  IMAGE_LAYER_KIND,
  createImageLayerStep,
  createInputLayerStep,
} from '@/features/pipeline/layer-kinds'
import {
  createAiStep,
  createEmbeddedDocumentStep,
  createGroupStep,
  createPipeline,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import {
  fillInputLayer,
  inputLayerOf,
  itemPipeline,
  workflowLayerPipeline,
  workflowProblem,
} from '@/features/workflows/segments'
import { CanvasSize, createWorkflow } from '@/features/workflows/workflow'
import type { WorkflowDefinition } from '@/features/workflows/workflow'

const UPSCALE = {
  tool: AiToolId.Upscale,
  settings: { model: 'm', scale: 4, iterations: 1, tta: false },
} as const

function definition(
  steps: ReadonlyArray<PipelineStep>,
  inputs: string[] = ['src-1'],
): WorkflowDefinition {
  const { id: _id, name: _name, ...rest } = createWorkflow('Test')
  return {
    ...rest,
    pipeline: createPipeline(canvasOfSize(100, 50), steps),
    inputs,
  }
}

function pipelineOf(...steps: ReadonlyArray<PipelineStep>) {
  return createPipeline(canvasOfSize(1, 1), steps)
}

describe('inputLayerOf', () => {
  it('is the input layer, wherever it is among the steps', () => {
    const input = createInputLayerStep()
    const steps = [
      createSharpStep('blur'),
      createImageLayerStep('fixed'),
      input,
      createImageLayerStep(),
    ]

    expect(inputLayerOf(pipelineOf(...steps))).toEqual(input)
  })

  it('is found at any depth of groups and embedded document layers', () => {
    const input = createInputLayerStep()
    const embedded = createEmbeddedDocumentStep([
      createGroupStep([createGroupStep([input])]),
    ])

    expect(inputLayerOf(pipelineOf(createImageLayerStep(), embedded))).toEqual(
      input,
    )
  })

  it('refuses a pipeline with no input layer, which no workflow is', () => {
    expect(() =>
      inputLayerOf(
        pipelineOf(createImageLayerStep('a'), createSharpStep('blur')),
      ),
    ).toThrow('This pipeline has no input layer.')
  })
})

describe('fillInputLayer', () => {
  it('turns the input layer into an image layer drawing the image, with its id, name and placement, and leaves the other layers as they are', () => {
    const input = { ...createInputLayerStep(), name: 'Photo', opacity: 40 }
    const logo = createImageLayerStep('logo')

    const filled = fillInputLayer(pipelineOf(input, logo), 'src-9')

    const { kind: _kind, ...kept } = input
    expect(filled.steps[0]).toEqual({
      ...kept,
      kind: IMAGE_LAYER_KIND,
      sourceId: 'src-9',
    })
    expect(filled.steps[1]).toEqual(logo)
  })

  it('fills an input layer inside an embedded document layer', () => {
    const input = createInputLayerStep()
    const embedded = createEmbeddedDocumentStep([input])

    const filled = fillInputLayer(pipelineOf(embedded), 'src-9')

    expect(filled.steps[0]).toMatchObject({
      steps: [{ id: input.id, kind: IMAGE_LAYER_KIND, sourceId: 'src-9' }],
    })
  })

  it('refuses a pipeline with no input layer, which no workflow is', () => {
    expect(() => fillInputLayer(pipelineOf(), 'a')).toThrow(
      'This pipeline has no input layer.',
    )
  })
})

describe('itemPipeline', () => {
  const image = { id: 'src-9', width: 640, height: 480 }
  const layer = createInputLayerStep()
  const base = definition([layer])

  it('keeps the size set on the canvas for a fixed canvas', () => {
    const pipeline = itemPipeline(
      { ...base, canvasSize: CanvasSize.Fixed },
      image,
    )

    expect(pipeline.canvas).toEqual(base.pipeline.canvas)
    expect(pipeline.steps[0]).toMatchObject({ sourceId: 'src-9' })
  })

  it('takes the size of the image, and keeps the background, when it matches each input image', () => {
    const coloured = {
      ...base,
      canvasSize: CanvasSize.MatchInput,
      pipeline: {
        ...base.pipeline,
        canvas: { width: 10, height: 10, background: '#ff0000' },
      },
    }

    expect(itemPipeline(coloured, image).canvas).toEqual({
      width: 640,
      height: 480,
      background: '#ff0000',
    })
  })
})

describe('workflowProblem', () => {
  const input = createInputLayerStep()

  it('is undefined for a workflow with an input image', () => {
    expect(workflowProblem(definition([input]))).toBeUndefined()
  })

  it('asks for an input image', () => {
    expect(workflowProblem(definition([input], []))).toBe(
      'Add at least one image to run the workflow on.',
    )
  })

  it('runs AI steps inside embedded document layers', () => {
    const embedded = createEmbeddedDocumentStep([input, createAiStep(UPSCALE)])

    expect(workflowProblem(definition([embedded]))).toBeUndefined()
  })
})

describe('the pipeline a workflow layer draws', () => {
  it('is the workflow on the layer’s image, at the size its canvas mode gives', () => {
    const matched = {
      ...definition([createInputLayerStep(), createSharpStep('flip')]),
      canvasSize: CanvasSize.MatchInput,
    }

    const pipeline = workflowLayerPipeline(matched, {
      id: 'src-layer',
      width: 30,
      height: 20,
    })

    expect(pipeline.canvas).toMatchObject({ width: 30, height: 20 })
    expect(pipeline.steps[0]).toMatchObject({
      kind: IMAGE_LAYER_KIND,
      sourceId: 'src-layer',
    })
  })

  it('draws without an input when the layer has no image: the workflow as it is, on its own canvas', () => {
    const fixed = {
      ...definition([createInputLayerStep()]),
      canvasSize: CanvasSize.Fixed,
    }

    const pipeline = workflowLayerPipeline(fixed, undefined)

    expect(pipeline).toEqual(fixed.pipeline)
  })
})
