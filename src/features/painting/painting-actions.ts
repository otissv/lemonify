import { planInputCache } from '@/features/documents/browser-plan-inputs'
import { appliedMaskStroke } from '@/features/masks/applied-mask-stroke'
import { findLayerImage } from '@/features/painting/layer-space'
import { InvalidChangeError } from '@/features/pipeline/document-change'
import {
  SelectionEditError,
  editedSelection,
} from '@/features/painting/selection'
import type {
  Selection,
  SelectionEdit,
  SelectionShapeMode,
} from '@/features/painting/selection'
import { loadedMaskShape } from '@/features/painting/select-functions'
import { strokeUnderSelection } from '@/features/painting/selection-strokes'
import type { Stroke } from '@/features/painting/stroke'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import {
  currentPipeline,
  documentSession,
  usePipelineStore,
} from '@/store/pipeline-store'

function pixelLayerOf(
  documentId: string,
  stepId: string,
): PixelLayerStep | undefined {
  const pipeline = currentPipeline(usePipelineStore.getState(), documentId)
  const step =
    pipeline === undefined ? undefined : findStep(pipeline, stepId)?.step
  return step !== undefined && isPixelLayer(step) ? step : undefined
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
    step !== undefined && isPixelLayer(step) ? step.painting : undefined
  return { head: painting?.head, count: painting?.count ?? 0 }
}

/**
 * Saves a finished stroke on a pixel layer's painting, as one undoable
 * change, and answers whether the server kept it: false when the step is gone
 * or is not a pixel layer, or the server refused the change and it was taken
 * back. The stroke goes on screen at once, and is added to the painting the
 * browser plans from, which a plan of the new painting waits for (section 3
 * of the browser preview to-do).
 */
export async function paintStroke(
  documentId: string,
  stepId: string,
  drawn: Stroke,
): Promise<boolean> {
  const layer = pixelLayerOf(documentId, stepId)
  if (layer === undefined) return false
  const stroke = strokeUnderSelection(drawn, layer)
  const before = confirmedPainting(documentId, stepId)
  void planInputCache.addStroke(layer.painting?.head, stroke)
  await applyEdit(documentId, { type: 'add-stroke', stepId, stroke })
  const after = confirmedPainting(documentId, stepId)
  return after.head === stroke.id || after.count > before.count
}

/**
 * Makes a pixel layer's mask permanent (Apply mask, masks decisions 13 and
 * 15), as one undoable change: the browser makes the same clear stroke the
 * server will store, from the same shared code, and adds it to the painting it
 * plans from, so the layer is drawn at once. When it cannot make it (the
 * mask's painting or the layer's image is not known here), the server's
 * painting is read once it is saved, as for any stroke. Nothing when the
 * layer has no mask.
 */
export async function applyMask(
  documentId: string,
  stepId: string,
): Promise<void> {
  const layer = pixelLayerOf(documentId, stepId)
  const pipelines = usePipelineStore.getState()
  const pipeline = currentPipeline(pipelines, documentId)
  const session = documentSession(pipelines, documentId)
  if (layer?.mask === undefined || pipeline === undefined) return
  const strokeId = crypto.randomUUID()
  const sources = session?.confirmed.sources ?? []
  const stroke = await appliedMaskStroke(
    {
      strokeChain: async (head) => (await planInputCache.painting(head)) ?? [],
      imageSize: async (sourceId) => {
        const found = findLayerImage(sources, sourceId)
        if (!found.found)
          throw new InvalidChangeError("The layer's image is not known here.")
        return found.image
      },
    },
    pipeline,
    stepId,
    strokeId,
  ).catch((error: unknown) => {
    if (error instanceof InvalidChangeError) return undefined
    throw error
  })
  if (stroke !== undefined)
    void planInputCache.addStroke(layer.painting?.head, stroke)
  await applyEdit(documentId, { type: 'apply-mask', stepId, strokeId })
}

/** Gives a pixel layer a mask from its selection, showing or with `hide` hiding what is selected, and selects nothing, as one undoable change (masks decision 11); nothing when nothing is selected or the layer has a mask. */
export function maskFromSelection(
  documentId: string,
  stepId: string,
  hide: boolean,
): void {
  const layer = pixelLayerOf(documentId, stepId)
  if (layer?.selection === undefined || layer.mask !== undefined) return
  void applyEdit(documentId, { type: 'mask-from-selection', stepId, hide })
}

const NOT_LOADED = 'The mask could not be loaded as a selection. Try again.'

/** Loads step `stepId`'s mask as the selection of pixel layer `layerId` (masks decision 16), as a new selection or joined to the one there is at `strength`, as one undoable change. The core makes the shape from the document as it is saved. Answers why it could not be made, or '' once it is sent. */
export async function loadMaskAsSelection(
  documentId: string,
  stepId: string,
  layerId: string,
  mode: SelectionShapeMode,
  strength: number,
): Promise<string> {
  try {
    const shape = await loadedMaskShape({
      data: { documentId, stepId, layerId },
    })
    return editSelection(documentId, layerId, {
      shape: { mode, shape, strength },
    })
  } catch (error) {
    return error instanceof Error && error.message !== ''
      ? error.message
      : NOT_LOADED
  }
}

/** Takes a pixel layer's painting away, giving back its image as it was, as one undoable change; nothing if it has no painting. */
export function clearPainting(documentId: string, stepId: string): void {
  if (pixelLayerOf(documentId, stepId)?.painting === undefined) return
  void applyEdit(documentId, { type: 'clear-painting', stepId })
}

/** Sets what is selected on a pixel layer as one undoable change (painting decision 36), or with null selects nothing; nothing when it would change nothing. */
export function setSelection(
  documentId: string,
  stepId: string,
  selection: Selection | null,
): void {
  const layer = pixelLayerOf(documentId, stepId)
  if (layer === undefined) return
  if (selection === null && layer.selection === undefined) return
  void applyEdit(documentId, { type: 'set-selection', stepId, selection })
}

/** Edits a pixel layer's selection as the core makes the edit (`editedSelection`), as one undoable change. Answers why it cannot be made, or '' once it is sent. */
export function editSelection(
  documentId: string,
  stepId: string,
  edit: SelectionEdit,
): string {
  const layer = pixelLayerOf(documentId, stepId)
  if (layer === undefined) return ''
  try {
    setSelection(documentId, stepId, editedSelection(layer.selection, edit))
    return ''
  } catch (error) {
    if (error instanceof SelectionEditError) return error.message
    throw error
  }
}
