import type {
  ClickSelectMatte,
  ClickSelectRequest,
  ClickSelectTarget,
} from '@/features/ai/click-select'
import { appApi } from '@/features/api/app-api'
import type { DocumentView } from '@/features/documents/document'
import type { JobView } from '@/features/jobs/job-view'

/** Click to select on the server's GPU (AI tools decisions 12 to 14). */
export function queueClickSelect({
  documentId,
  stepId,
  ...body
}: ClickSelectRequest): Promise<JobView> {
  return appApi.aiLayerTools.clickSelect({
    params: { id: documentId, stepId },
    body,
  })
}

/** What the clicks select, which changes nothing (decision 13). */
export function queueClickSelectPreview({
  documentId,
  stepId,
  ...body
}: ClickSelectTarget): Promise<JobView> {
  return appApi.aiLayerTools.previewClickSelect({
    params: { id: documentId, stepId },
    body,
  })
}

/** Adds what this browser selected to the step's mask (decision 7). */
export function addClickSelectMatte({
  documentId,
  stepId,
  ...body
}: ClickSelectMatte): Promise<DocumentView> {
  return appApi.aiLayerTools.addClickSelect({
    params: { id: documentId, stepId },
    body,
  })
}
