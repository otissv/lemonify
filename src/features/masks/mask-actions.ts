import { planInputCache } from '@/features/documents/browser-plan-inputs'
import {
  asStepMask,
  maskIssue,
  maskOf,
  withAddedMaskStep,
} from '@/features/masks/mask'
import type { MaskStep, StepMask } from '@/features/masks/mask'
import { transferredMask } from '@/features/masks/mask-functions'
import type { Stroke } from '@/features/painting/stroke'
import { PipelineStepKind, findStep } from '@/features/pipeline/pipeline'
import type { Pipeline, PipelineStep } from '@/features/pipeline/pipeline'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import {
  currentPipeline,
  documentSession,
  usePipelineStore,
} from '@/store/pipeline-store'

const NOT_MOVED = 'The mask could not be moved or copied. Try again.'
const NO_MASK = 'That step has no mask.'

/** Moves or copies step `fromId`'s mask to step `toId` as one undoable change (masks decision 17), lying where it shows on the canvas now; the core makes the mask. Answers why it could not be made, or '' once it is sent. */
export async function transferMask(
  documentId: string,
  fromId: string,
  toId: string,
  move: boolean,
): Promise<string> {
  try {
    const mask = await transferredMask({ data: { documentId, fromId, toId } })
    await applyEdit(documentId, {
      type: 'set-masks',
      masks: [
        { stepId: toId, mask },
        ...(move ? [{ stepId: fromId, mask: null }] : []),
      ],
    })
    return ''
  } catch (error) {
    return error instanceof Error && error.message !== ''
      ? error.message
      : NOT_MOVED
  }
}

/** A step's mask as a `set-mask` gives it: a mask layer's is always on and unpinned; undefined when it has none. */
function stepMaskOf(step: PipelineStep | undefined): StepMask | undefined {
  if (step?.mask === undefined) return undefined
  return step.kind === PipelineStepKind.MaskLayer
    ? asStepMask(step.mask)
    : step.mask
}

function stepIn(
  pipeline: Pipeline | undefined,
  stepId: string,
): PipelineStep | undefined {
  return pipeline === undefined ? undefined : findStep(pipeline, stepId)?.step
}

/** How many strokes the server has confirmed on the step's mask's painting, and its newest. */
function confirmedMaskPainting(
  documentId: string,
  stepId: string,
): { head: string | undefined; count: number } {
  const session = documentSession(usePipelineStore.getState(), documentId)
  const painting = stepIn(session?.confirmed.pipeline, stepId)?.mask?.painting
  return { head: painting?.head, count: painting?.count ?? 0 }
}

/**
 * Saves a finished brush stroke on a step's mask, or a mask layer's, as one
 * undoable change (masks decision 6, painting decision 26), and answers
 * whether the server kept it. The stroke is added to the painting the browser
 * plans from, so the mask is drawn with it at once.
 */
export async function paintMaskStroke(
  documentId: string,
  stepId: string,
  stroke: Stroke,
): Promise<boolean> {
  const pipeline = currentPipeline(usePipelineStore.getState(), documentId)
  const step = stepIn(pipeline, stepId)
  if (step?.mask === undefined) return false
  void planInputCache.addStroke(step.mask.painting?.head, stroke)
  const before = confirmedMaskPainting(documentId, stepId)
  await applyEdit(documentId, { type: 'add-mask-stroke', stepId, stroke })
  const after = confirmedMaskPainting(documentId, stepId)
  return after.head === stroke.id || after.count > before.count
}

/** Adds a part to the end of a step's mask's list as one undoable change (masks decision 18), such as a shape or gradient drawn on the canvas. Answers why the mask cannot take it, or '' once it is sent. */
export function addMaskPart(
  documentId: string,
  stepId: string,
  part: MaskStep,
): string {
  const pipeline = currentPipeline(usePipelineStore.getState(), documentId)
  const mask = stepMaskOf(stepIn(pipeline, stepId))
  if (mask === undefined) return NO_MASK
  const next = withAddedMaskStep(maskOf(mask), part)
  const problem = maskIssue(next)
  if (problem !== undefined) return problem
  void applyEdit(documentId, {
    type: 'set-mask',
    stepId,
    mask: { ...next, enabled: mask.enabled, pinned: mask.pinned },
  })
  return ''
}
