import type {
  ObjectRemovalFill,
  ObjectRemovalRequest,
} from '@/features/ai/object-removal'
import { appApi } from '@/features/api/app-api'
import type { DocumentView } from '@/features/documents/document'
import type { JobView } from '@/features/jobs/job-view'

/** Object removal on the server's GPU (AI tools decisions 16 to 19). */
export function queueObjectRemoval({
  documentId,
  layerId,
  ...body
}: ObjectRemovalRequest): Promise<JobView> {
  return appApi.aiLayerTools.removeObject({
    params: { id: documentId, layerId },
    body,
  })
}

/** Adds what this browser filled as a new pixel layer above the layer (decision 17). */
export function addObjectRemovalFill({
  documentId,
  layerId,
  ...body
}: ObjectRemovalFill): Promise<DocumentView> {
  return appApi.aiLayerTools.addFill({
    params: { id: documentId, layerId },
    body,
  })
}
