import { AI_STEP_KIND } from '@/features/ai/ai-tools'
import type { Canvas } from '@/features/pipeline/canvas'
import {
  CLIP_SPAN,
  MASKED_SPAN,
  PipelineStepKind,
  isGroupMember,
  planSteps,
} from '@/features/pipeline/pipeline'
import type {
  Pipeline,
  PipelineStep,
  PlanStep,
} from '@/features/pipeline/pipeline'
import { stepsThrough } from '@/features/pipeline/step-input'
import { inputLayerOf, itemPipeline } from '@/features/workflows/segments'
import type { InputImage } from '@/features/workflows/segments'
import type { WorkflowDefinition } from '@/features/workflows/workflow'
import {
  CANVAS_NODE_ID,
  INPUTS_NODE_ID,
  OUTPUT_NODE_ID,
} from '@/features/workflows/workflow-graph-layout'

/** Steps that a workflow thumbnail may apply, with every AI step left out, at any depth of embedded document layers. */
export function omitAiSteps(
  steps: ReadonlyArray<PlanStep>,
): ReadonlyArray<PlanStep> {
  const kept: PlanStep[] = []
  for (const step of steps) {
    if (step.kind === AI_STEP_KIND) continue
    if (step.kind === MASKED_SPAN) {
      kept.push({ ...step, steps: [...omitAiSteps(step.steps)] })
      continue
    }
    if (step.kind === CLIP_SPAN) {
      kept.push({
        ...step,
        base: [...omitAiSteps(step.base)],
        steps: [...omitAiSteps(step.steps)],
      })
      continue
    }
    if (step.kind !== PipelineStepKind.EmbeddedDocument) {
      kept.push(step)
      continue
    }
    kept.push({ ...step, steps: withoutAi(step.steps) })
  }
  return kept
}

function withoutAi(steps: ReadonlyArray<PipelineStep>): PipelineStep[] {
  return steps.flatMap((step): PipelineStep[] => {
    if (step.kind === AI_STEP_KIND) return []
    if (step.kind === PipelineStepKind.Group) {
      return [{ ...step, steps: withoutAi(step.steps).filter(isGroupMember) }]
    }
    if (step.kind === PipelineStepKind.EmbeddedDocument) {
      return [{ ...step, steps: withoutAi(step.steps) }]
    }
    return [step]
  })
}

/** A workflow's pipeline as its diagram pictures show it, on the server and in the browser alike. */
export type FilledWorkflow = {
  pipeline: Pipeline
  /** The id of the input layer, which keeps its id once an image is drawn in it. */
  inputLayerId: string
}

/** The input image the diagram pictures draw: the one chosen, else the last added; undefined while the workflow has none. */
export function shownInputIdOf(
  definition: WorkflowDefinition,
  sourceId: string | undefined,
): string | undefined {
  return sourceId ?? definition.inputs.at(-1)
}

/**
 * The pipeline with `image` drawn in its input layer, on the canvas a run
 * would give it, which is what the diagram pictures show; as it is, its input
 * layer drawing nothing, when there is no image that can be found.
 */
export function filledWorkflow(
  definition: WorkflowDefinition,
  image: InputImage | undefined,
): FilledWorkflow {
  return {
    pipeline:
      image === undefined
        ? definition.pipeline
        : itemPipeline(definition, image),
    inputLayerId: inputLayerOf(definition.pipeline).id,
  }
}

export type WorkflowThumbShown = {
  canvas: Canvas
  steps: ReadonlyArray<PlanStep>
}

function through(
  pipeline: Pipeline,
  stepId: string,
): ReadonlyArray<PlanStep> | undefined {
  const shown = stepsThrough(pipeline, stepId)
  return shown === undefined ? undefined : omitAiSteps(shown)
}

/**
 * Which steps to render for a workflow diagram node. AI steps are never run
 * for thumbnails: the picture stops before them, and the same picture is kept
 * for every node after until a Sharp step changes it. A step inside an
 * embedded document layer shows that layer's own picture; a group, which is
 * not a step of the picture, shows none.
 */
export function shownForWorkflowNode(
  filledPipeline: Pipeline,
  nodeId: string,
  /** The id of the input layer, which keeps its id once an image is drawn in it. */
  inputLayerId: string,
): WorkflowThumbShown | undefined {
  const { canvas } = filledPipeline
  if (nodeId === CANVAS_NODE_ID) return { canvas, steps: [] }
  if (nodeId === OUTPUT_NODE_ID) {
    return { canvas, steps: omitAiSteps(planSteps(filledPipeline)) }
  }
  if (nodeId === INPUTS_NODE_ID) {
    const shown = through(filledPipeline, inputLayerId)
    return shown === undefined ? undefined : { canvas, steps: shown }
  }
  const shown = through(filledPipeline, nodeId)
  return shown === undefined ? undefined : { canvas, steps: shown }
}
