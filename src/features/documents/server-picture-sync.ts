import { PreviewStatus } from '@/features/documents/document-render'
import type { ServerPicture } from '@/features/documents/document-render'
import { waitForJob } from '@/features/jobs/follow-job'
import { requestPictureTiles } from '@/features/render/render-functions'
import { errorMessage } from '@/lib/error-message'
import { JobKind, JobState } from '@/server/jobs/job-types'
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
  documentId: string,
  throughStepId: string,
  status: PreviewStatus,
  error?: string,
): void {
  const store = useBrowserPictureStore.getState()
  const before = store.serverPictures[documentId]
  store.setServerPicture(
    documentId,
    withStatus(before, throughStepId, status, error),
  )
}

/**
 * Asks the server for the picture through the last step the browser cannot
 * draw, at full size and kept as tiles (decision 27), as the document is saved, and waits for it on the live-update channel
 * (decision 5 of the browser preview to-do). The last picture stays while the
 * next is made, so the engine keeps drawing on it. A job a newer request
 * replaced ends cancelled and is ignored.
 */
export async function refreshServerPicture(
  documentId: string,
  throughStepId: string,
  signal: AbortSignal,
): Promise<void> {
  setStatus(documentId, throughStepId, PreviewStatus.Rendering)
  try {
    const queued = await requestPictureTiles({
      data: { documentId, throughStepId },
    })
    const ended = await waitForJob(queued.id, signal)
    if (ended === undefined || ended.state === JobState.Cancelled) return
    const { result } = ended
    if (ended.state === JobState.Done && result?.kind === JobKind.Preview) {
      useBrowserPictureStore.getState().setServerPicture(documentId, {
        status: PreviewStatus.Ready,
        throughStepId,
        key: result.key,
        size: { width: result.width, height: result.height },
      })
      return
    }
    setStatus(
      documentId,
      throughStepId,
      PreviewStatus.Failed,
      ended.error ?? PICTURE_FAILED,
    )
  } catch (error) {
    if (signal.aborted) return
    setStatus(
      documentId,
      throughStepId,
      PreviewStatus.Failed,
      errorMessage(error, PICTURE_FAILED),
    )
  }
}
