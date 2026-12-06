import { SELECT_ACTIONS } from '@/features/painting/select-action-ids'
import {
  canvasClip,
  findLayerImage,
  layerFrame,
} from '@/features/painting/layer-space'
import {
  editSelection,
  paintStroke,
  setSelection,
} from '@/features/painting/painting-actions'
import { canvasSelection } from '@/features/painting/selection'
import type { SelectionAmountOp } from '@/features/painting/selection-amount'
import { StrokeClipSchema } from '@/features/painting/stroke'
import type { Stroke } from '@/features/painting/stroke'
import { layerSettingsOf } from '@/features/pipeline/layer'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
import {
  currentPipeline,
  documentSession,
  usePipelineStore,
} from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'

export {
  SELECT_ACTIONS,
  isSelectAction,
} from '@/features/painting/select-action-ids'

const AMOUNT_OPS: Readonly<Record<string, SelectionAmountOp>> = {
  [SELECT_ACTIONS.feather]: 'feather',
  [SELECT_ACTIONS.grow]: 'grow',
  [SELECT_ACTIONS.shrink]: 'shrink',
}

/** The pixel layer selected in the document, with the canvas as it sits on the layer; undefined when another step or none is selected, or its image is not known. */
function selectedLayer(
  documentId: string,
): { layer: PixelLayerStep; clip: Stroke['clip'] } | undefined {
  const pipelines = usePipelineStore.getState()
  const pipeline = currentPipeline(pipelines, documentId)
  const session = documentSession(pipelines, documentId)
  const stepId = useUiStore.getState().selectedSteps[documentId]
  if (pipeline === undefined || session === undefined || stepId === undefined)
    return undefined
  const step = findStep(pipeline, stepId)?.step
  if (step === undefined || !isPixelLayer(step)) return undefined
  const found = findLayerImage(session.confirmed.sources, step.sourceId)
  if (!found.found) return undefined
  const { canvas } = pipeline
  const frame = layerFrame(canvas, found.image, layerSettingsOf(step))
  return {
    layer: step,
    clip: StrokeClipSchema.parse(canvasClip(canvas, frame)),
  }
}

/** Whether a Select menu action can be done now: Select all on any pixel layer, the others only on one with something selected. */
export function canRunSelectAction(id: string, documentId: string): boolean {
  const selected = selectedLayer(documentId)
  if (selected === undefined) return false
  if (id === SELECT_ACTIONS.all) return true
  return selected.layer.selection !== undefined
}

/** Does a Select menu action on the selected pixel layer, through the same code as the selection tools. */
export function runSelectAction(id: string, documentId: string): void {
  const selected = selectedLayer(documentId)
  if (selected === undefined) return
  const { layer, clip } = selected
  const store = useUiStore.getState()
  const amount = AMOUNT_OPS[id]
  if (amount !== undefined) {
    store.setSelectionAmount({ documentId, stepId: layer.id, op: amount })
    return
  }
  switch (id) {
    case SELECT_ACTIONS.all:
      setSelection(documentId, layer.id, canvasSelection(clip))
      return
    case SELECT_ACTIONS.deselect:
      setSelection(documentId, layer.id, null)
      return
    case SELECT_ACTIONS.invert: {
      const problem = editSelection(documentId, layer.id, { invert: true })
      if (problem !== '') store.setLiveNotice(problem)
      return
    }
    case SELECT_ACTIONS.delete:
      void paintStroke(documentId, layer.id, {
        id: crypto.randomUUID(),
        tool: 'clear',
        clip,
      })
      return
  }
}
