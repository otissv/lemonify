import { PreviewStatus } from '@/features/documents/document-render'
import type { ServerPicture } from '@/features/documents/document-render'
import { waitForJob } from '@/features/jobs/follow-job'
import {
  requestPictureTiles,
  requestWorkflowPictureTiles,
} from '@/features/render/render-functions'
import { errorMessage } from '@/lib/error-message'
import type { PictureSize } from '@/features/pipeline/canvas'
import { JobKind, JobState } from '@/server/jobs/job-types'
import type { JobResult } from '@/server/jobs/job-types'
import type { JobView } from '@/server/services/job-service'
import { useBrowserPictureStore } from '@/store/browser-picture-store'

const PICTURE_FAILED = 'The server could not make its part of the picture.'

/** The last picture, with a new status: it stays on screen while the next is made or fails. */
function withStatus(
  before: ServerPicture | undefined,
  throughStepId: string,
  status: PreviewStatus,
  error?: string,
): ServerPicture {
  const { key, size } = before ?? {}
  return {
    status,
    throughStepId: before?.throughStepId ?? throughStepId,
    ...(key === undefined ? {} : { key }),
    ...(size === undefined ? {} : { size }),
    ...(error === undefined ? {} : { error }),
  }
}

function setStatus(
  id: string,
  throughStepId: string,
  status: PreviewStatus,
  error?: string,
): void {
  const store = useBrowserPictureStore.getState()
  const before = store.serverPictures[id]
  store.setServerPicture(id, withStatus(before, throughStepId, status, error))
}

/** How one kind of item asks for its picture as tiles: the job that makes it, and the picture its result names. */
interface PictureTilesAsk {
  queue: () => Promise<JobView>
  pictureOf: (
    result: JobResult | null,
  ) => { key: string; size: PictureSize } | undefined
}

/**
 * Asks the server for a picture at full size kept as tiles (decision 27)
 * and waits for it on the live-update channel (decision 5 of the browser
 * preview to-do), keeping it under `id`. The last picture stays while the
 * next is made, so the engine keeps drawing on it. A job a newer request
 * replaced ends cancelled and is ignored.
 */
async function refreshPictureTiles(
  id: string,
  throughStepId: string,
  ask: PictureTilesAsk,
  signal: AbortSignal,
): Promise<void> {
  setStatus(id, throughStepId, PreviewStatus.Rendering)
  try {
    const queued = await ask.queue()
    const ended = await waitForJob(queued.id, signal)
    if (ended === undefined || ended.state === JobState.Cancelled) return
    const picture =
      ended.state === JobState.Done ? ask.pictureOf(ended.result) : undefined
    if (picture !== undefined) {
      useBrowserPictureStore.getState().setServerPicture(id, {
        status: PreviewStatus.Ready,
        throughStepId,
        ...picture,
      })
      return
    }
    setStatus(
      id,
      throughStepId,
      PreviewStatus.Failed,
      ended.error ?? PICTURE_FAILED,
    )
  } catch (error) {
    if (signal.aborted) return
    setStatus(
      id,
      throughStepId,
      PreviewStatus.Failed,
      errorMessage(error, PICTURE_FAILED),
    )
  }
}

/** Asks the server for a document's picture through the last step the browser cannot draw, as the document is saved (decisions 5 and 27). */
export function refreshServerPicture(
  documentId: string,
  throughStepId: string,
  signal: AbortSignal,
): Promise<void> {
  return refreshPictureTiles(
    documentId,
    throughStepId,
    {
      queue: () => requestPictureTiles({ data: { documentId, throughStepId } }),
      pictureOf: (result) =>
        result?.kind === JobKind.Preview
          ? {
              key: result.key,
              size: { width: result.width, height: result.height },
            }
          : undefined,
    },
    signal,
  )
}

/** Asks the server for a workflow diagram node's picture through the last step the browser cannot draw, with `sourceId` (else the last input image added) in its input layer, as the workflow is saved (decision 37). */
export function refreshWorkflowPicture(
  workflowId: string,
  throughStepId: string,
  sourceId: string | undefined,
  signal: AbortSignal,
): Promise<void> {
  return refreshPictureTiles(
    workflowId,
    throughStepId,
    {
      queue: () =>
        requestWorkflowPictureTiles({
          data:
            sourceId === undefined
              ? { workflowId, throughStepId }
              : { workflowId, throughStepId, sourceId },
        }),
      pictureOf: (result) => {
        if (result?.kind !== JobKind.WorkflowPreview) return undefined
        const { picture } = result
        if (picture === null) return undefined
        return {
          key: picture.key,
          size: { width: picture.width, height: picture.height },
        }
      },
    },
    signal,
  )
}
