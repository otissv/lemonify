import type { OnnxMaskMatte, OnnxMaskRequest } from '@/features/ai/onnx-mask'
import { appApi } from '@/features/api/app-api'
import type { DocumentView } from '@/features/documents/document'
import type { JobView } from '@/features/jobs/job-view'

/** A mask tool on the server's GPU (AI tools decisions 1, 5, 23 and 33). */
export function queueOnnxMask({
  documentId,
  stepId,
  ...body
}: OnnxMaskRequest): Promise<JobView> {
  return appApi.aiLayerTools.makeMask({
    params: { id: documentId, stepId },
    body,
  })
}

/** Adds what this browser worked out to the step's mask (decision 7). */
export function addOnnxMask({
  documentId,
  stepId,
  ...body
}: OnnxMaskMatte): Promise<DocumentView> {
  return appApi.aiLayerTools.addMask({
    params: { id: documentId, stepId },
    body,
  })
}
