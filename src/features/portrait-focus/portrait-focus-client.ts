import { appApi } from '@/features/api/app-api'
import type { DocumentView } from '@/features/documents/document'
import type { JobView } from '@/features/jobs/job-view'
import type {
  PictureBefore,
  PortraitDepthRequest,
  PortraitDepthSave,
  PortraitFocusAt,
} from '@/features/portrait-focus/portrait-focus-requests'

/** Works a Portrait focus step's depth out on the server's GPU (AI tools decisions 25 and 30). */
export function queuePortraitDepth({
  documentId,
  stepId,
  ...body
}: PortraitDepthRequest): Promise<JobView> {
  return appApi.portraitFocus.workOutDepth({
    params: { id: documentId, stepId },
    body,
  })
}

/** The picture before the step, for this browser to work the depth out from (decision 28). */
export function portraitPictureBefore({
  documentId,
  stepId,
}: {
  documentId: string
  stepId: string
}): Promise<PictureBefore> {
  return appApi.portraitFocus.pictureBefore({
    params: { id: documentId, stepId },
  })
}

/** Keeps the depth this browser worked out (decision 28). */
export function savePortraitDepth({
  documentId,
  stepId,
  ...body
}: PortraitDepthSave): Promise<DocumentView> {
  return appApi.portraitFocus.addDepth({
    params: { id: documentId, stepId },
    body,
  })
}

/** Sets the focus to the depth where the canvas was clicked (decision 27). */
export function portraitFocusAt({
  documentId,
  stepId,
  ...body
}: PortraitFocusAt): Promise<DocumentView> {
  return appApi.portraitFocus.focusAt({
    params: { id: documentId, stepId },
    body,
  })
}
