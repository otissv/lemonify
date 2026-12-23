import { appApi } from '@/features/api/app-api'
import type {
  ColourRange,
  ColourRangePart,
} from '@/features/masks/colour-range'
import type { MaskStep } from '@/features/masks/mask'
import type { SelectionShape } from '@/features/painting/selection'

/** The selection Color Range gives on a pixel layer (masks decision 13). */
export function colourRangeShape({
  documentId,
  layerId,
  range,
}: {
  documentId: string
  layerId: string
  range: ColourRange
}): Promise<SelectionShape> {
  return appApi.layerTools.colourRangeSelection({
    params: { id: documentId, layerId },
    body: range,
  })
}

/** The part Color Range adds to a step's mask; the editor adds it as one change. */
export function colourRangeMaskPart({
  documentId,
  stepId,
  ...body
}: ColourRangePart & {
  documentId: string
  stepId: string
}): Promise<MaskStep> {
  return appApi.layerTools.colourRangePart({
    params: { id: documentId, stepId },
    body,
  })
}
