import { appApi } from '@/features/api/app-api'
import type { StepMask } from '@/features/masks/mask'
import type {
  DrawnMask,
  MaskViewRequest,
  OutlineRequest,
} from '@/features/masks/mask-requests'
import type { SelectionShape } from '@/features/painting/selection'

/** The mask a step gets when another step's mask is moved or copied to it (masks decision 17). */
export function transferredMask({
  documentId,
  fromId,
  toId,
}: {
  documentId: string
  fromId: string
  toId: string
}): Promise<StepMask> {
  return appApi.layerTools.maskForStep({
    params: { id: documentId, stepId: fromId, toId },
  })
}

/** The selection that loads a step's mask onto a pixel layer (masks decision 16). */
export function loadedMaskShape({
  documentId,
  stepId,
  layerId,
}: {
  documentId: string
  stepId: string
  layerId: string
}): Promise<SelectionShape> {
  return appApi.layerTools.maskAsSelection({
    params: { id: documentId, stepId, layerId },
  })
}

/** A mask's greys, drawn by the server for a mask only it can read (masks section 6). */
export function maskViewImage({
  documentId,
  stepId,
  ...body
}: MaskViewRequest & {
  documentId: string
  stepId: string
}): Promise<DrawnMask> {
  return appApi.layerTools.maskView({
    params: { id: documentId, stepId },
    body,
  })
}

/** The edge of a selection that loads a mask only the server can read (masks decision 16). */
export function selectionOutlineImage(
  body: OutlineRequest,
): Promise<DrawnMask> {
  return appApi.layerTools.selectionOutline({ body })
}
