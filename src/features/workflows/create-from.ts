import { z } from 'zod'

import { canvasOfSize } from '@/features/pipeline/canvas'
import type { Canvas, PictureSize } from '@/features/pipeline/canvas'
import { layerSettingsOf } from '@/features/pipeline/layer'
import {
  IMAGE_LAYER_KIND,
  INPUT_LAYER_KIND,
  createInputLayerStep,
  isImageLayer,
  isInputLayer,
  layerImage,
} from '@/features/pipeline/layer-kinds'
import type {
  ImageLayerStep,
  InputLayerStep,
  LayerStep,
} from '@/features/pipeline/layer-kinds'
import { DocumentPipelineSchema } from '@/features/pipeline/input-layer-rules'
import {
  createEmbeddedDocumentStep,
  createPipeline,
  effectiveSteps,
  findStep,
  isContainerStep,
  replaceStep,
} from '@/features/pipeline/pipeline'
import type {
  EmbeddedDocumentStep,
  Pipeline,
  PipelineStep,
} from '@/features/pipeline/pipeline'
import { CopyTarget, copyStepsInto } from '@/features/pipeline/step-kinds'
import { defaultOutputSettings } from '@/features/workflows/output-settings'
import {
  CanvasSize,
  WorkflowDefinitionSchema,
} from '@/features/workflows/workflow'
import type { WorkflowDefinition } from '@/features/workflows/workflow'

/** What a new workflow made from a document does with the images of its other image layers, besides the one that becomes its input layer. */
export const ImageChoice = {
  /** Every other image layer keeps its image, a fixed picture in every item. */
  Keep: 'keep',
  /** Every other image layer, at any depth of groups and embedded document layers, is emptied, and its image becomes an input. */
  Remove: 'remove',
} as const

export const ImageChoiceSchema = z.enum([ImageChoice.Keep, ImageChoice.Remove])
export type ImageChoice = z.infer<typeof ImageChoiceSchema>

/** The input layer choice that adds a new, empty input layer first instead of making an image layer the input layer. */
export const NEW_INPUT_LAYER = 'new'

/** Which image layer of the document becomes the new workflow's input layer (its step id), or `new` (decision 5 of the input layer to-do, workflow from a document). */
export const InputLayerChoiceSchema = z.union([
  z.literal(NEW_INPUT_LAYER),
  z.uuid(),
])
export type InputLayerChoice = z.infer<typeof InputLayerChoiceSchema>

/** Why a new document or workflow cannot be made from the source given. */
export class CreateFromError extends Error {
  override readonly name = 'CreateFromError'
}

const NOT_FOUND = 'That step is not in the pipeline.'
const NOT_AN_INPUT =
  'Choose an image layer that is on, or a new input layer, to put each input image in.'
const NOT_A_CONTAINER =
  'Choose a group or an embedded document layer to make it from.'
const NEEDS_SIZE =
  'This workflow takes the size of each input image and has none. Give the new document a width and height.'
const SIZE_DECIDED =
  'The new document takes its size from the workflow. Leave out the width and height.'

/** The steps a new item is made from: the whole pipeline, or the steps of one group or embedded document layer, whose own placement is left behind. */
function sourceSteps(
  pipeline: Pipeline,
  containerId: string | undefined,
): ReadonlyArray<PipelineStep> {
  if (containerId === undefined) return pipeline.steps
  const found = findStep(pipeline, containerId)
  if (found === undefined) throw new CreateFromError(NOT_FOUND)
  if (!isContainerStep(found.step)) throw new CreateFromError(NOT_A_CONTAINER)
  return found.step.steps
}

/**
 * The image layers that can become a new workflow's input layer: those that
 * are on, at any depth of the steps it is made from (the whole pipeline, or a
 * group's or embedded document layer's), in order.
 */
export function inputLayerCandidates(
  pipeline: Pipeline,
  containerId: string | undefined,
): ImageLayerStep[] {
  const candidates: ImageLayerStep[] = []
  for (const step of effectiveSteps({
    steps: sourceSteps(pipeline, containerId),
  })) {
    if (isImageLayer(step) && step.enabled) candidates.push(step)
  }
  return candidates
}

/** The image layer as the input layer, with its id, name and placement; its image becomes an input. */
function asInputLayer({
  kind: _kind,
  sourceId: _image,
  ...layer
}: ImageLayerStep): InputLayerStep {
  return { ...layer, kind: INPUT_LAYER_KIND }
}

/** Whether the choice empties this layer in the new workflow. */
function removes(choice: ImageChoice, layer: LayerStep): boolean {
  return layer.kind === IMAGE_LAYER_KIND && choice === ImageChoice.Remove
}

export type WorkflowFromPipelineOptions = {
  inputLayer: InputLayerChoice
  images: ImageChoice
  /** A group or embedded document layer whose steps become the new workflow's top level. */
  containerId?: string
}

/**
 * The definition of a new workflow made from a document's pipeline. The image
 * layer chosen becomes the input layer and its image the first input, or, with
 * `new`, an empty input layer goes first. Each step is copied by its kind's
 * rule; the images the choice removes become inputs too. The canvas is the
 * document's, at a set size, and the output is the default, since a document
 * stores none.
 */
export function workflowFromPipeline(
  pipeline: Pipeline,
  options: WorkflowFromPipelineOptions,
): WorkflowDefinition {
  const from = sourceSteps(pipeline, options.containerId)
  const inputs = new Set<string>()
  let withInput: PipelineStep[] = [createInputLayerStep(), ...from]
  if (options.inputLayer !== NEW_INPUT_LAYER) {
    const chosen = inputLayerCandidates(pipeline, options.containerId).find(
      ({ id }) => id === options.inputLayer,
    )
    if (chosen === undefined) throw new CreateFromError(NOT_AN_INPUT)
    if (chosen.sourceId !== undefined) inputs.add(chosen.sourceId)
    withInput = replaceStep({ steps: [...from] }, asInputLayer(chosen)).steps
  }
  const steps = copyStepsInto(withInput, {
    target: CopyTarget.Workflow,
    layerImage(layer) {
      const image = layerImage(layer)
      if (!removes(options.images, layer)) return image
      if (image !== undefined) inputs.add(image)
      return undefined
    },
  })
  return WorkflowDefinitionSchema.parse({
    pipeline: createPipeline(pipeline.canvas, steps),
    canvasSize: CanvasSize.Fixed,
    inputs: [...inputs],
    output: defaultOutputSettings(),
  })
}

/** The name a new item starts from: the container's, when it has one, or else the source's own. */
export function sourceName(
  pipeline: Pipeline,
  containerId: string | undefined,
  fallback: string,
): string {
  if (containerId === undefined) return fallback
  const found = findStep(pipeline, containerId)
  if (found === undefined || !isContainerStep(found.step)) return fallback
  return found.step.name ?? fallback
}

/** The image a workflow shows in its input layer: the last input image added. */
export function shownInputImage(
  definition: WorkflowDefinition,
): string | undefined {
  return definition.inputs.at(-1)
}

/**
 * The canvas of a new document made from a workflow. A workflow with a set
 * size gives its own canvas; one that takes each input image's size gives the
 * size of the image it shows, or the size given when it shows none, with its
 * background.
 */
export function documentCanvas(
  definition: WorkflowDefinition,
  shownSize: PictureSize | undefined,
  given: PictureSize | undefined,
): Canvas {
  const { canvas } = definition.pipeline
  if (definition.canvasSize === CanvasSize.Fixed || shownSize !== undefined) {
    if (given !== undefined) throw new CreateFromError(SIZE_DECIDED)
  }
  if (definition.canvasSize === CanvasSize.Fixed) return canvas
  const size = shownSize ?? given
  if (size === undefined) throw new CreateFromError(NEEDS_SIZE)
  return {
    ...canvasOfSize(size.width, size.height),
    background: canvas.background,
  }
}

export type DocumentFromWorkflowOptions = {
  canvas: Canvas
  /** A group or embedded document layer whose steps become the new document's top level. */
  containerId?: string
}

/**
 * The pipeline of a new document made from a workflow: the input layer becomes
 * an image layer holding the image the workflow shows (empty when it shows
 * none), and every other step is copied by its kind's rule.
 */
export function documentFromWorkflow(
  definition: WorkflowDefinition,
  options: DocumentFromWorkflowOptions,
): Pipeline {
  const shown = shownInputImage(definition)
  const steps = copyStepsInto(
    sourceSteps(definition.pipeline, options.containerId),
    {
      target: CopyTarget.Document,
      layerImage: (layer) => (isInputLayer(layer) ? shown : layerImage(layer)),
    },
  )
  return DocumentPipelineSchema.parse(createPipeline(options.canvas, steps))
}

/**
 * A workflow added to a document: an embedded document layer named after it
 * holding a copy of its steps, not tied to it, with its input layer as an
 * image layer drawing the chosen image, or empty when none is chosen.
 */
export function embeddedFromWorkflow(
  definition: WorkflowDefinition,
  name: string,
  sourceId: string | undefined,
): EmbeddedDocumentStep {
  const steps = copyStepsInto(definition.pipeline.steps, {
    target: CopyTarget.Document,
    layerImage: (layer) => (isInputLayer(layer) ? sourceId : layerImage(layer)),
  })
  return createEmbeddedDocumentStep(steps, name)
}

/** A document as an embedded document layer: named `name`, holding a copy of its steps with their images. */
export function embeddedFromDocument(
  pipeline: Pipeline,
  name: string,
): EmbeddedDocumentStep {
  const steps = copyStepsInto(pipeline.steps, {
    target: CopyTarget.Document,
    layerImage,
  })
  return createEmbeddedDocumentStep(steps, name)
}

/**
 * The embedded document layer a document layer or workflow layer becomes when
 * it is converted: `copy` (of what the layer uses) in the layer's place, with
 * its id, whether it is on, its name when it has one, and where it is placed.
 */
export function convertedLayer(
  layer: LayerStep,
  copy: EmbeddedDocumentStep,
): EmbeddedDocumentStep {
  return {
    ...copy,
    ...layerSettingsOf(layer),
    id: layer.id,
    enabled: layer.enabled,
    ...(layer.name === undefined ? {} : { name: layer.name }),
  }
}

/**
 * A workflow as a workflow layer draws it, for a new item made from that
 * layer: the layer's image is its only input image, or, when the layer has
 * none, it has no input.
 */
export function drawnByLayer(
  definition: WorkflowDefinition,
  sourceId: string | undefined,
): WorkflowDefinition {
  return { ...definition, inputs: sourceId === undefined ? [] : [sourceId] }
}
