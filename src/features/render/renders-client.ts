import { appApi } from '@/features/api/app-api'
import type { JobView } from '@/features/jobs/job-view'
import type {
  ClearedResults,
  ExportRequest,
  PreviewRequest,
  ThumbnailsRequest,
  WorkflowPreviewRequest,
  WorkflowThumbnailsRequest,
  WorkflowTilesRequest,
} from '@/features/render/render-requests'

/** The website's requests for pictures. Each answers with the job to follow. */

type OfDocument<TRequest> = TRequest & { documentId: string }
type OfWorkflow<TRequest> = TRequest & { workflowId: string }

export function requestPreview({
  documentId,
  ...body
}: OfDocument<PreviewRequest>): Promise<JobView> {
  return appApi.renders.preview({ params: { id: documentId }, body })
}

/** The picture through a step at full size as tiles, which the browser engines draw the later steps on (decisions 5 and 27 of the browser preview to-do). */
export function requestPictureTiles({
  documentId,
  ...body
}: OfDocument<PreviewRequest>): Promise<JobView> {
  return appApi.renders.pictureTiles({ params: { id: documentId }, body })
}

export function requestThumbnails({
  documentId,
  ...body
}: OfDocument<ThumbnailsRequest>): Promise<JobView> {
  return appApi.renders.thumbnails({ params: { id: documentId }, body })
}

/** A full-size export; when the job is done, its result is downloaded. */
export function requestExport({
  documentId,
  ...body
}: OfDocument<ExportRequest>): Promise<JobView> {
  return appApi.renders.export({ params: { id: documentId }, body })
}

/** Runs an AI step on the server. */
export function requestAiStep({
  documentId,
  stepId,
}: {
  documentId: string
  stepId: string
}): Promise<JobView> {
  return appApi.aiSteps.run({ params: { id: documentId, stepId } })
}

/** Deletes the AI results a document no longer uses. */
export function clearUnusedResults(
  documentId: string,
): Promise<ClearedResults> {
  return appApi.renders.clearUnused({ params: { id: documentId } })
}

export function requestWorkflowPreview({
  workflowId,
  ...body
}: OfWorkflow<WorkflowPreviewRequest>): Promise<JobView> {
  return appApi.workflowRenders.preview({ params: { id: workflowId }, body })
}

/** A workflow diagram node's picture at full size as tiles, which the browser engines draw the nodes after it on (decision 37 of the browser preview to-do). */
export function requestWorkflowPictureTiles({
  workflowId,
  ...body
}: OfWorkflow<WorkflowTilesRequest>): Promise<JobView> {
  return appApi.workflowRenders.pictureTiles({
    params: { id: workflowId },
    body,
  })
}

export function requestWorkflowThumbnails({
  workflowId,
  ...body
}: OfWorkflow<WorkflowThumbnailsRequest>): Promise<JobView> {
  return appApi.workflowRenders.thumbnails({ params: { id: workflowId }, body })
}
