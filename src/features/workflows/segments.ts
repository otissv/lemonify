import { canvasOfSize } from '@/features/pipeline/canvas'
import { IMAGE_LAYER_KIND, isInputLayer } from '@/features/pipeline/layer-kinds'
import type {
  ImageLayerStep,
  InputLayerStep,
} from '@/features/pipeline/layer-kinds'
import { leafSteps, replaceStep } from '@/features/pipeline/pipeline'
import type { Pipeline } from '@/features/pipeline/pipeline'
import { CanvasSize } from '@/features/workflows/workflow'
import type { WorkflowDefinition } from '@/features/workflows/workflow'

/** The size of an input image, which a run may take for its canvas. */
export type InputImage = { id: string; width: number; height: number }

const NO_INPUT = 'Add at least one image to run the workflow on.'
const NO_INPUT_LAYER = 'This pipeline has no input layer.'

/**
 * Where an input image goes: the workflow's input layer, at any depth of
 * groups and embedded document layers. Every image layer is a fixed picture
 * that draws the same image in every item. Undefined for a pipeline with no
 * input layer, which only a document has.
 */
export function inputSlot(pipeline: Pipeline): InputLayerStep | undefined {
  for (const step of leafSteps(pipeline)) {
    if (isInputLayer(step)) return step
  }
  return undefined
}

/** The input layer as an image layer drawing `sourceId`, with its id, name and placement. */
function filledLayer(
  { kind: _kind, ...layer }: InputLayerStep,
  sourceId: string,
): ImageLayerStep {
  return { ...layer, kind: IMAGE_LAYER_KIND, sourceId }
}

/**
 * The pipeline with `sourceId` drawn in its input layer, which becomes an
 * image layer. Throws for a pipeline with no input layer, which no workflow
 * has (`WorkflowPipelineSchema`).
 */
export function fillInputSlot(pipeline: Pipeline, sourceId: string): Pipeline {
  const slot = inputSlot(pipeline)
  if (slot === undefined) throw new RangeError(NO_INPUT_LAYER)
  return replaceStep(pipeline, filledLayer(slot, sourceId))
}

/**
 * The pipeline one input image runs through: the workflow's pipeline with the
 * image in its input layer, on the canvas the workflow sets or, when its
 * canvas matches each input image, on a canvas of the image's size with the
 * workflow's background.
 */
export function itemPipeline(
  definition: WorkflowDefinition,
  image: InputImage,
): Pipeline {
  const { pipeline } = definition
  const canvas =
    definition.canvasSize === CanvasSize.MatchInput
      ? {
          ...canvasOfSize(image.width, image.height),
          background: pipeline.canvas.background,
        }
      : pipeline.canvas
  return fillInputSlot({ ...pipeline, canvas }, image.id)
}

/**
 * The pipeline a workflow layer draws: the workflow on the layer's image, as
 * a run's item would be, or, when the layer has no image, the workflow as it
 * is on its own canvas, where the input layer draws nothing.
 */
export function workflowLayerPipeline(
  definition: WorkflowDefinition,
  image: InputImage | undefined,
): Pipeline {
  if (image !== undefined) return itemPipeline(definition, image)
  return definition.pipeline
}

/** Why a workflow cannot run yet, in plain words, or undefined when it can. */
export function workflowProblem(
  definition: WorkflowDefinition,
): string | undefined {
  if (definition.inputs.length === 0) return NO_INPUT
  return undefined
}
