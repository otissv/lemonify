import type { PlacedPicture } from '@/features/ai/picture-base64'
import { appApi } from '@/features/api/app-api'

/** A pixel layer's own pixels, for an AI tool that runs in this browser (AI tools decision 7). */
export function layerPicture({
  documentId,
  layerId,
}: {
  documentId: string
  layerId: string
}): Promise<PlacedPicture> {
  return appApi.layerTools.layerPicture({ params: { id: documentId, layerId } })
}
