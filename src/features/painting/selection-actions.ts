import type { QueryClient } from '@tanstack/react-query'

import { SELECT_ACTIONS } from '@/features/painting/select-action-ids'
import { layerClipNow } from '@/features/painting/layer-clip'
import {
  editSelection,
  paintStroke,
  setSelection,
} from '@/features/painting/painting-actions'
import { canvasSelection } from '@/features/painting/selection'
import type { SelectionAmountOp } from '@/features/painting/selection-amount'
import type { Stroke } from '@/features/painting/stroke'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
import { currentPipeline, usePipelineStore } from '@/store/pipeline-store'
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
  const pipeline = currentPipeline(usePipelineStore.getState(), documentId)
  const stepId = useUiStore.getState().selectedSteps[documentId]
  if (pipeline === undefined || stepId === undefined) return undefined
  const step = findStep(pipeline, stepId)?.step
  if (step === undefined || !isPixelLayer(step)) return undefined
  const clip = layerClipNow(documentId, step)
  return clip === undefined ? undefined : { layer: step, clip }
}

/** Whether a Select menu action can be done now: Select all on any pixel layer, the others only on one with something selected. */
export function canRunSelectAction(id: string, documentId: string): boolean {
  const selected = selectedLayer(documentId)
  if (selected === undefined) return false
  if (
    id === SELECT_ACTIONS.all ||
    id === SELECT_ACTIONS.colourRange ||
    id === SELECT_ACTIONS.quickMask
  )
    return true
  return selected.layer.selection !== undefined
}

/** Does a Select menu action on the selected pixel layer, through the same code as the selection tools. */
export function runSelectAction(
  client: QueryClient,
  id: string,
  documentId: string,
): void {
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
    case SELECT_ACTIONS.refine:
      store.setSelectAndMask({ documentId, stepId: layer.id })
      return
    case SELECT_ACTIONS.colourRange:
      store.setColourRange({ documentId, stepId: layer.id })
      return
    case SELECT_ACTIONS.quickMask:
      store.toggleQuickMask(documentId)
      return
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
      void paintStroke(client, documentId, layer.id, {
        id: crypto.randomUUID(),
        tool: 'clear',
        clip,
      })
      return
  }
}
