import { useEffect } from 'react'

import { PreviewStatus } from '@/features/documents/document-render'
import type {
  BrowserPlanned,
  ServerPicture,
} from '@/features/documents/document-render'
import {
  drawEnginePicture,
  engineStatusOf,
  startSourceOf,
} from '@/features/documents/engine-drawing'
import { enginePictures } from '@/features/documents/picture-loader'
import type { ScreenView } from '@/features/documents/screen-tiles'
import { refreshServerPicture } from '@/features/documents/server-picture-sync'
import { useBrowserPlanned } from '@/features/documents/use-browser-plan'
import { useEngineThumbnails } from '@/features/documents/use-engine-thumbnails'
import { useScreenView } from '@/features/documents/use-screen-view'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'
import { withLiveStrokes } from '@/features/pipeline/plan/live-stroke'
import type { LiveStroke } from '@/features/pipeline/plan/live-stroke'
import { PREVIEW_DELAY_MS } from '@/features/pipeline/use-preview'
import type { EngineStatus } from '@/features/render-engine/engine-kind'
import {
  drawsInBrowser,
  renderEngine,
} from '@/features/render-engine/use-render-engine'
import { errorMessage } from '@/lib/error-message'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'

const DRAW_FAILED = 'The browser could not draw the picture.'

/**
 * Asks the server for the picture through the last step the browser cannot
 * draw, once the document is saved, unless it has that picture already
 * (decision 5 of the browser preview to-do). It waits while edits are being
 * saved, as the server can only draw what it has.
 */
function useServerPictureLoading(
  documentId: string,
  drawing: boolean,
  planned: BrowserPlanned | undefined,
): void {
  const settled = usePipelineStore((state) => {
    const session = documentSession(state, documentId)
    return session !== undefined && session.pending.length === 0
  })
  const start = planned?.plan?.start
  const server = start?.kind === BrowserStartKind.Server ? start : undefined
  const key = server?.key
  const throughStepId = server?.throughStepId

  useEffect(() => {
    if (
      !drawing ||
      !settled ||
      key === undefined ||
      throughStepId === undefined
    )
      return
    const have = useBrowserPictureStore.getState().serverPictures[documentId]
    if (have?.key === key && have.throughStepId === throughStepId) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void refreshServerPicture(documentId, throughStepId, controller.signal)
    }, PREVIEW_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [documentId, drawing, settled, key, throughStepId])
}

/** The plan with the strokes being drawn on their layers, when the engine draws them; as it is otherwise. */
function drawnPlan(
  plan: BrowserRenderPlan,
  live: ReadonlyArray<LiveStroke> | undefined,
): BrowserRenderPlan {
  if (live === undefined) return plan
  return withLiveStrokes(plan, live) ?? plan
}

/**
 * Draws the plan with the engine for the view on screen and shows it,
 * keeping the last frame while it draws or when it fails. The tiles of the
 * frame on screen are kept, so a picture it shows already is not drawn again
 * and a move of the view draws only the tiles newly on screen.
 */
function useEngineDrawing(
  documentId: string,
  drawing: boolean,
  planned: BrowserPlanned | undefined,
  server: ServerPicture | undefined,
  screen: ScreenView | undefined,
  live: ReadonlyArray<LiveStroke> | undefined,
): void {
  useEffect(() => {
    if (!drawing || planned === undefined) return
    const store = useBrowserPictureStore.getState()
    const { view } = planned
    if (planned.plan === undefined) {
      store.setEngineStatus(
        documentId,
        PreviewStatus.Failed,
        planned.error ?? DRAW_FAILED,
      )
      return
    }
    const client = renderEngine.client()
    if (client === undefined) return
    const plan = drawnPlan(planned.plan, live)
    const status = engineStatusOf(plan, server)
    const start = startSourceOf(documentId, plan, server)
    if (start === undefined) {
      store.setEngineStatus(documentId, status.status, status.error)
      return
    }
    const shown = store.enginePreviews[documentId]?.frame
    const controller = new AbortController()
    drawEnginePicture(
      {
        plan,
        view,
        start,
        ...(screen === undefined ? {} : { screen }),
        ...(shown === undefined ? {} : { shown }),
      },
      client,
      enginePictures,
      controller.signal,
    ).then(
      (frame) => {
        if (frame === undefined || controller.signal.aborted) return
        useBrowserPictureStore.getState().setEnginePreview(documentId, {
          ...status,
          frame,
        })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        useBrowserPictureStore
          .getState()
          .setEngineStatus(
            documentId,
            PreviewStatus.Failed,
            errorMessage(error, DRAW_FAILED),
          )
      },
    )
    return () => {
      controller.abort()
    }
  }, [documentId, drawing, planned, server, screen, live])
}

/**
 * Keeps a document's canvas picture drawn by the browser engine while one
 * draws the canvas (sections 4 and 5.1 of the browser preview to-do): the
 * engine draws the browser's plan of the shown picture the moment it
 * changes, the part on screen as sharp as the view shows it, and
 * the server is asked only for its part, the picture through the last step
 * the browser cannot draw. The strokes being drawn are drawn with it, as
 * they will be saved, each time they change, and the small pictures of the
 * steps are drawn with it (section 7). Nothing happens while the server
 * previews draw the canvas (decision 13) or no engine has started yet.
 */
export function useEnginePreview(
  documentId: string,
  engine: EngineStatus,
): void {
  const drawing = drawsInBrowser(engine)
  const planned = useBrowserPlanned(documentId)
  const server = useBrowserPictureStore(
    (state) => state.serverPictures[documentId],
  )
  const screen = useScreenView(documentId)
  const live = useBrowserPictureStore((state) => state.liveStrokes[documentId])
  useServerPictureLoading(documentId, drawing, planned)
  useEngineDrawing(documentId, drawing, planned, server, screen, live)
  useEngineThumbnails(documentId, drawing)
}
