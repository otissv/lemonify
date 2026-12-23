import { appApi } from '@/features/api/app-api'
import type { BucketArea } from '@/features/painting/area-runs'
import type {
  BucketRequest,
  BucketStroke,
  WandRequest,
} from '@/features/painting/stroke'

type OnLayer<TRequest> = {
  documentId: string
  /** The pixel layer clicked. */
  stepId: string
  request: TRequest
}

/** The paint bucket's stroke for a click on a pixel layer (decision 40 of the painting to-do); the editor saves it as any stroke. */
export function bucketStroke({
  documentId,
  stepId,
  request,
}: OnLayer<BucketRequest>): Promise<BucketStroke> {
  return appApi.layerTools.bucketStroke({
    params: { id: documentId, layerId: stepId },
    body: request,
  })
}

/** The area the magic wand selects for a click on a pixel layer (decision 37 of the painting to-do). */
export function wandArea({
  documentId,
  stepId,
  request,
}: OnLayer<WandRequest>): Promise<BucketArea> {
  return appApi.layerTools.wandArea({
    params: { id: documentId, layerId: stepId },
    body: request,
  })
}
