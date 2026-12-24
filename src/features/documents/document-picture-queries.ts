import { queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import type {
  DocumentPreview,
  ServerThumbnailAsk,
  ServerThumbnails,
} from '@/features/documents/document-render'
import {
  PICTURE_FAILED,
  ServerPictureKind,
  madeByJob,
  serverPictureKey,
  settled,
} from '@/features/documents/server-pictures'
import {
  StepViewPart,
  previewPictureRequest,
  stepViewOf,
} from '@/features/overlay/step-view'
import type { StepView } from '@/features/overlay/step-view'
import { toolStepIds } from '@/features/overlay/tool-steps'
import {
  requestPreview,
  requestThumbnails,
} from '@/features/render/renders-client'
import { readAgain } from '@/lib/read-again'
import { JobKind } from '@/server/jobs/job-types'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'

/** How long edits settle before the preview is asked for, so a burst of changes renders once. */
export const PREVIEW_DELAY_MS = 120
export const THUMBNAIL_DELAY_MS = 300

/** The step picture the canvas shows, for the document as it is saved and the step selected now. */
function viewedStep(documentId: string): StepView | undefined {
  const session = documentSession(usePipelineStore.getState(), documentId)
  if (!session) return undefined
  const ui = useUiStore.getState()
  return stepViewOf(
    ui.selectedSteps[documentId],
    session.confirmed.pipeline,
    ui.stepViews[documentId] ?? StepViewPart.Tool,
  )
}

function previewRequest(
  documentId: string,
  view: StepView | undefined,
): Parameters<typeof requestPreview>[0] {
  const session = documentSession(usePipelineStore.getState(), documentId)
  if (view === undefined || !session) return { documentId }
  return {
    documentId,
    ...previewPictureRequest(session.confirmed.pipeline, view),
  }
}

/** The picture the server makes for the canvas: the document as it is saved, or the picture before the selected step when a tool draws on it. */
export function documentPreviewQuery(
  documentId: string,
  delayMs: number = PREVIEW_DELAY_MS,
) {
  return queryOptions({
    queryKey: serverPictureKey(ServerPictureKind.Preview, documentId),
    queryFn: async ({ signal }): Promise<DocumentPreview> => {
      await settled(delayMs, signal)
      const view = viewedStep(documentId)
      const result = await madeByJob(
        () => requestPreview(previewRequest(documentId, view)),
        signal,
      )
      if (result?.kind !== JobKind.Preview) throw new Error(PICTURE_FAILED)
      return {
        key: result.key,
        size: { width: result.width, height: result.height },
        ...(view === undefined ? {} : { view }),
        pendingStepIds: result.pendingStepIds,
        waitingLayerIds: result.waitingLayerIds,
        outOfDateDepthIds: result.outOfDateDepthIds,
        problems: result.problems,
      }
    },
  })
}

/** The preview the server made last. */
export function heldPreview(
  client: QueryClient,
  documentId: string,
): DocumentPreview | undefined {
  return client.getQueryData(documentPreviewQuery(documentId).queryKey)
}

/** Makes the preview again and gives it, or undefined when it could not be made. A read that is given up because its page closed is begun again, since an AI run goes on whatever page is showing. */
export async function previewMadeAgain(
  client: QueryClient,
  documentId: string,
): Promise<DocumentPreview | undefined> {
  const options = documentPreviewQuery(documentId, 0)
  const { queryKey } = options
  const timesMade = (): number =>
    client.getQueryState(queryKey)?.dataUpdateCount ?? 0
  for (;;) {
    const before = timesMade()
    await readAgain(client, options)
    if (timesMade() > before) return heldPreview(client, documentId)
    if (client.getQueryState(queryKey)?.status === 'error') return undefined
  }
}

/** What the server is asked for: what the engine leaves to it while one draws the canvas, or else a small picture after every step and before each step a tool draws on. */
function thumbnailRequest(
  documentId: string,
  ask: ServerThumbnailAsk | undefined,
): Parameters<typeof requestThumbnails>[0] {
  if (ask !== undefined) {
    return {
      documentId,
      stepIds: [...ask.stepIds],
      beforeStepIds: [...ask.beforeStepIds],
      tileStepIds: [...ask.tileStepIds],
    }
  }
  const session = documentSession(usePipelineStore.getState(), documentId)
  const beforeStepIds = session ? toolStepIds(session.confirmed.pipeline) : []
  return { documentId, beforeStepIds }
}

/**
 * The small pictures the server makes: those `ask` names while a browser
 * engine draws the canvas, with the pictures as tiles the engine draws the
 * rest on (decisions 12 and 36 of the browser preview to-do), or else every
 * step's. A step whose picture cannot be made is simply left without one.
 */
export function documentThumbnailsQuery(
  documentId: string,
  ask: ServerThumbnailAsk | undefined,
) {
  return queryOptions({
    queryKey: serverPictureKey(ServerPictureKind.Thumbnails, documentId),
    queryFn: async ({ signal }): Promise<ServerThumbnails> => {
      await settled(THUMBNAIL_DELAY_MS, signal)
      const result = await madeByJob(
        () => requestThumbnails(thumbnailRequest(documentId, ask)),
        signal,
      )
      if (result?.kind !== JobKind.Thumbnail) throw new Error(PICTURE_FAILED)
      return { thumbnails: result.thumbnails, tiles: result.tiles }
    },
  })
}
