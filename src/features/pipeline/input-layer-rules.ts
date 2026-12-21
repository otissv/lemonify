import { isPixelLayer, isInputLayer } from '@/features/pipeline/layer-kinds'
import {
  PipelineStepKind,
  PipelineSchema,
  effectiveSteps,
  findStep,
  isContainerStep,
  leafSteps,
} from '@/features/pipeline/pipeline'
import type { Pipeline, PipelineStep } from '@/features/pipeline/pipeline'

/** Why a document's pipeline may not hold an input layer. */
export const ONLY_IN_A_WORKFLOW = 'Only a workflow has an input layer.'
export const EXACTLY_ONE = 'A workflow has exactly one input layer.'
const NOT_REMOVED =
  'The input layer cannot be removed: each input image goes in it.'
const NOT_SWITCHED_OFF =
  'The input layer cannot be switched off: each input image goes in it.'
/** Why a workflow's pipeline may not hold painting (decision 6 of the painting to-do). */
export const NO_PAINTING_IN_WORKFLOWS =
  'A workflow cannot be painted: paint in a document, and use it as a document layer.'

type Steps = { steps: ReadonlyArray<PipelineStep> }

/** Why a workflow's pipeline may not hold a Portrait focus step (AI tools decision 29). */
export const NO_PORTRAIT_FOCUS_IN_WORKFLOWS =
  'Portrait focus is not offered in workflows: its depth fits only the picture it was worked out from.'

/** Whether any step, at any depth, is a Portrait focus step. */
export function holdsPortraitFocus(pipeline: Steps): boolean {
  return leafSteps(pipeline).some(
    (step) => step.kind === PipelineStepKind.PortraitFocus,
  )
}

/** How many input layers the steps hold, at any depth of groups and embedded document layers. */
export function inputLayerCount(pipeline: Steps): number {
  let count = 0
  for (const step of leafSteps(pipeline)) if (isInputLayer(step)) count += 1
  return count
}

/** Whether the step is the input layer, or a group or embedded document layer that holds it. */
export function holdsInputLayer(step: PipelineStep): boolean {
  if (isInputLayer(step)) return true
  return isContainerStep(step) && inputLayerCount(step) > 0
}

/** Whether a step can be removed: not the input layer, nor a group or embedded document layer that holds it. */
export function canRemoveStep(step: PipelineStep): boolean {
  return !holdsInputLayer(step)
}

/** Whether a step can be switched off: not the input layer, nor a group or embedded document layer that holds it. */
export function canSwitchOff(step: PipelineStep): boolean {
  return !holdsInputLayer(step)
}

/** A document's pipeline: one that holds no input layer, at any depth. */
export const DocumentPipelineSchema = PipelineSchema.refine(
  (pipeline) => inputLayerCount(pipeline) === 0,
  { message: ONLY_IN_A_WORKFLOW },
)

/** Whether every input layer counts as on: its own switch on, and no group or embedded document layer around it off. */
function inputLayersOn(pipeline: Steps): boolean {
  for (const step of effectiveSteps(pipeline)) {
    if (isInputLayer(step) && !step.enabled) return false
  }
  return true
}

/** Whether any pixel layer or mask in the steps, at any depth, is painted. */
export function holdsPainting(pipeline: Steps): boolean {
  return pipeline.steps.some((step): boolean => {
    if (step.mask?.painting !== undefined) return true
    if (isPixelLayer(step) && step.painting !== undefined) return true
    return isContainerStep(step) && holdsPainting(step)
  })
}

/** A workflow's pipeline: one that holds exactly one input layer, at any depth, which is on, and no painting. */
export const WorkflowPipelineSchema = PipelineSchema.refine(
  (pipeline) => inputLayerCount(pipeline) === 1,
  { message: EXACTLY_ONE },
)
  .refine(inputLayersOn, { message: NOT_SWITCHED_OFF })
  .refine((pipeline) => !holdsPainting(pipeline), {
    message: NO_PAINTING_IN_WORKFLOWS,
  })
  .refine((pipeline) => !holdsPortraitFocus(pipeline), {
    message: NO_PORTRAIT_FOCUS_IN_WORKFLOWS,
  })

/** Why removing or switching off `stepId` would leave the workflow without its input layer, or undefined when it would not. */
export function inputLayerKeptProblem(
  pipeline: Pipeline,
  change:
    | { type: 'remove-step'; stepId: string }
    | { type: 'set-enabled'; stepId: string; enabled: boolean },
): string | undefined {
  const found = findStep(pipeline, change.stepId)
  if (found === undefined || !holdsInputLayer(found.step)) return undefined
  if (change.type === 'remove-step') return NOT_REMOVED
  return change.enabled ? undefined : NOT_SWITCHED_OFF
}

/** Why a change took an input layer away or added one, or undefined when it kept the count. */
export function inputLayerCountProblem(
  before: Pipeline,
  after: Pipeline,
): string | undefined {
  const was = inputLayerCount(before)
  if (inputLayerCount(after) === was) return undefined
  return was === 0 ? ONLY_IN_A_WORKFLOW : EXACTLY_ONE
}
