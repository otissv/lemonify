import type { QueryClient } from '@tanstack/react-query'

import { addStroke } from '@/features/documents/drawing-queries'
import {
  asStepMask,
  maskIssue,
  maskOf,
  withAddedMaskStep,
  withMaskStep,
} from '@/features/masks/mask'
import type { MaskStep, StepMask } from '@/features/masks/mask'
import { transferredMask } from '@/features/masks/mask-client'
import type { CarriedMask, Stroke } from '@/features/painting/stroke'
import type { MaskTarget } from '@/features/layer-tools/layer-target'
import {
  QuickMaskError,
  quickMaskOf,
  quickMaskSelection,
  withQuickMaskPart,
  withQuickMaskStroke,
} from '@/features/masks/quick-mask'
import { layerClipNow } from '@/features/painting/layer-clip'
import { setSelection } from '@/features/painting/painting-actions'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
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
const NO_LAYER = 'Quick Mask works on a pixel layer whose image is known.'
const PART_GONE = 'That part is no longer in the mask.'

/** Where `part` is in `steps`, the last place it is found, or -1 when it is not there. */
function placeOf(steps: ReadonlyArray<MaskStep>, part: MaskStep): number {
  const wanted = JSON.stringify(part)
  for (let index = steps.length - 1; index >= 0; index -= 1)
    if (JSON.stringify(steps[index]) === wanted) return index
  return -1
}

/** Moves or copies step `fromId`'s mask to step `toId` as one undoable change (masks decision 17), lying where it shows on the canvas now; the core makes the mask. Answers why it could not be made, or '' once it is sent. */
export async function transferMask(
  documentId: string,
  fromId: string,
  toId: string,
  move: boolean,
): Promise<string> {
  try {
    const mask = await transferredMask({ documentId, fromId, toId })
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

/** The pixel layer whose selection Quick Mask works on, as it is now, and where the canvas lies on it; undefined when it is gone. */
function quickMaskLayer(
  documentId: string,
  stepId: string,
): { layer: PixelLayerStep; clip: Stroke['clip'] } | undefined {
  const pipeline = currentPipeline(usePipelineStore.getState(), documentId)
  const step = stepIn(pipeline, stepId)
  if (step === undefined || !isPixelLayer(step)) return undefined
  const clip = layerClipNow(documentId, step)
  return clip === undefined ? undefined : { layer: step, clip }
}

/** Makes one Quick Mask edit on the layer's selection as one `set-selection` change (masks decision 13); answers why it could not be made, or '' once it is sent. */
function editQuickMask(
  documentId: string,
  stepId: string,
  edit: (applied: CarriedMask) => CarriedMask,
): string {
  const found = quickMaskLayer(documentId, stepId)
  const pipeline = currentPipeline(usePipelineStore.getState(), documentId)
  if (found === undefined || pipeline === undefined) return NO_LAYER
  try {
    const applied = quickMaskOf(
      found.layer.selection,
      found.clip,
      pipeline.canvas,
    )
    setSelection(documentId, stepId, quickMaskSelection(edit(applied)))
    return ''
  } catch (error) {
    if (error instanceof QuickMaskError) return error.message
    throw error
  }
}

/**
 * Saves a finished brush stroke on what the mask tools work on, as one
 * undoable change, and answers whether it was kept: on a step's mask or a
 * mask layer's (masks decision 6, painting decision 26), added to the
 * painting the browser plans from so the mask is drawn with it at once; or
 * in Quick Mask on the pixel layer's selection (masks decision 13).
 */
export async function paintMaskStroke(
  client: QueryClient,
  documentId: string,
  target: MaskTarget,
  stroke: Stroke,
): Promise<boolean> {
  const stepId = target.step.id
  if (target.of === 'selection')
    return (
      editQuickMask(documentId, stepId, (applied) =>
        withQuickMaskStroke(applied, stroke),
      ) === ''
    )
  const pipeline = currentPipeline(usePipelineStore.getState(), documentId)
  const step = stepIn(pipeline, stepId)
  if (step?.mask === undefined) return false
  void addStroke(client, documentId, step.mask.painting?.head, stroke)
  const before = confirmedMaskPainting(documentId, stepId)
  await applyEdit(documentId, { type: 'add-mask-stroke', stepId, stroke })
  const after = confirmedMaskPainting(documentId, stepId)
  return after.head === stroke.id || after.count > before.count
}

/** Adds a part to the end of the list of what the mask tools work on, as one undoable change (masks decisions 13 and 18), such as a shape or gradient drawn on the canvas: a step's mask, a mask layer's, or the selection in Quick Mask. Answers why it cannot take it, or '' once it is sent. */
export function addMaskPart(
  documentId: string,
  target: MaskTarget,
  part: MaskStep,
): string {
  const stepId = target.step.id
  if (target.of === 'selection')
    return editQuickMask(documentId, stepId, (applied) =>
      withQuickMaskPart(applied, part),
    )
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

/**
 * Puts `next` in place of `previous`, a part added to what the mask tools
 * work on, as one undoable change: a box drawn on a mask moved or resized
 * after it was added (masks decisions 18 and 23). Answers why it could not,
 * or '' once it is sent.
 */
export function replaceMaskPart(
  documentId: string,
  target: MaskTarget,
  previous: MaskStep,
  next: MaskStep,
): string {
  const stepId = target.step.id
  if (target.of === 'selection') {
    let gone = false
    const problem = editQuickMask(documentId, stepId, (applied) => {
      const at = placeOf(applied.mask.steps, previous)
      if (at < 0) {
        gone = true
        return applied
      }
      return { ...applied, mask: withMaskStep(applied.mask, at, next) }
    })
    return gone ? PART_GONE : problem
  }
  const pipeline = currentPipeline(usePipelineStore.getState(), documentId)
  const mask = stepMaskOf(stepIn(pipeline, stepId))
  if (mask === undefined) return NO_MASK
  const at = placeOf(mask.steps, previous)
  if (at < 0) return PART_GONE
  const edited = withMaskStep(maskOf(mask), at, next)
  const problem = maskIssue(edited)
  if (problem !== undefined) return problem
  void applyEdit(documentId, {
    type: 'set-mask',
    stepId,
    mask: { ...edited, enabled: mask.enabled, pinned: mask.pinned },
  })
  return ''
}
