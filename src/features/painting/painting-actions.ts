import { planInputCache } from '@/features/documents/browser-plan-inputs'
import type { Stroke } from '@/features/painting/stroke'
import { isImageLayer } from '@/features/pipeline/layer-kinds'
import type { ImageLayerStep } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import {
  currentPipeline,
  documentSession,
  usePipelineStore,
} from '@/store/pipeline-store'

function imageLayerOf(
  documentId: string,
  stepId: string,
): ImageLayerStep | undefined {
  const pipeline = currentPipeline(usePipelineStore.getState(), documentId)
  const step =
    pipeline === undefined ? undefined : findStep(pipeline, stepId)?.step
  return step !== undefined && isImageLayer(step) ? step : undefined
}

/** How many strokes the server has confirmed on the layer, and its newest. */
function confirmedPainting(
  documentId: string,
  stepId: string,
): { head: string | undefined; count: number } {
  const session = documentSession(usePipelineStore.getState(), documentId)
  const step =
    session === undefined
      ? undefined
      : findStep(session.confirmed.pipeline, stepId)?.step
  const painting =
    step !== undefined && isImageLayer(step) ? step.painting : undefined
  return { head: painting?.head, count: painting?.count ?? 0 }
}

/**
 * Saves a finished stroke on an image layer's painting, as one undoable
 * change, and answers whether the server kept it: false when the step is gone
 * or is not an image layer, or the server refused the change and it was taken
 * back. The stroke goes on screen at once, and is added to the painting the
 * browser plans from, which a plan of the new painting waits for (section 3
 * of the browser preview to-do).
 */
export async function paintStroke(
  documentId: string,
  stepId: string,
  stroke: Stroke,
): Promise<boolean> {
  const layer = imageLayerOf(documentId, stepId)
  if (layer === undefined) return false
  const before = confirmedPainting(documentId, stepId)
  void planInputCache.addStroke(layer.painting?.head, stroke)
  await applyEdit(documentId, { type: 'add-stroke', stepId, stroke })
  const after = confirmedPainting(documentId, stepId)
  return after.head === stroke.id || after.count > before.count
}

/** Takes an image layer's painting away, giving back its image as it was, as one undoable change; nothing if it has no painting. */
export function clearPainting(documentId: string, stepId: string): void {
  if (imageLayerOf(documentId, stepId)?.painting === undefined) return
  void applyEdit(documentId, { type: 'clear-painting', stepId })
}
