import { appApi } from '@/features/api/app-api'
import type { StepMask } from '@/features/masks/mask'

/** The mask a pixel layer's transparency makes (masks decision 24), which the editor gives the layer as one change. */
export function transparencyMask({
  documentId,
  layerId,
}: {
  documentId: string
  layerId: string
}): Promise<StepMask> {
  return appApi.layerTools.transparencyMask({
    params: { id: documentId, layerId },
  })
}
