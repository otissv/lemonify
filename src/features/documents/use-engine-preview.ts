import { useEffect } from 'react'

import { PreviewStatus } from '@/features/documents/document-render'
import type {
  BrowserPlanned,
  ServerPicture,
} from '@/features/documents/document-render'
import {
  StartSourceKind,
  drawEnginePicture,
  engineStatusOf,
  startSourceOf,
} from '@/features/documents/engine-drawing'
import { refreshServerPicture } from '@/features/documents/server-picture-sync'
import { useBrowserPlanned } from '@/features/documents/use-browser-plan'
import { sameStepView } from '@/features/overlay/step-view'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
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

/** Whether the frame on screen is already the picture a plan with no browser steps would draw. */
function showsAlready(
  documentId: string,
  planned: BrowserPlanned,
  startKey: string,
): boolean {
  const frame =
    useBrowserPictureStore.getState().enginePreviews[documentId]?.frame
  return (
    planned.plan?.steps.length === 0 &&
    frame?.key === startKey &&
    sameStepView(frame.view, planned.view)
  )
}

/** Draws the plan with the engine and shows it, keeping the last frame while it draws or when it fails. */
function useEngineDrawing(
  documentId: string,
  drawing: boolean,
  planned: BrowserPlanned | undefined,
  server: ServerPicture | undefined,
): void {
  useEffect(() => {
    if (!drawing || planned === undefined) return
    const store = useBrowserPictureStore.getState()
    const { plan, view } = planned
    if (plan === undefined) {
      store.setEngineStatus(
        documentId,
        PreviewStatus.Failed,
        planned.error ?? DRAW_FAILED,
      )
      return
    }
    const client = renderEngine.client()
    if (client === undefined) return
    const status = engineStatusOf(plan, server)
    const start = startSourceOf(documentId, plan, server)
    if (start === undefined) {
      store.setEngineStatus(documentId, status.status, status.error)
      return
    }
    const startKey = start.kind === StartSourceKind.Url ? start.key : undefined
    if (startKey !== undefined && showsAlready(documentId, planned, startKey)) {
      store.setEngineStatus(documentId, status.status, status.error)
      return
    }
    const controller = new AbortController()
    drawEnginePicture({ plan, view, start }, client, controller.signal).then(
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
  }, [documentId, drawing, planned, server])
}

/**
 * Keeps a document's canvas picture drawn by the browser engine while one
 * draws the canvas (section 4 of the browser preview to-do): the engine
 * draws the browser's plan of the shown picture the moment it changes, and
 * the server is asked only for its part, the picture through the last step
 * the browser cannot draw. Nothing happens while the server previews draw
 * the canvas (decision 13) or no engine has started yet.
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
  useServerPictureLoading(documentId, drawing, planned)
  useEngineDrawing(documentId, drawing, planned, server)
}
