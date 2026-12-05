import { useCallback, useEffect, useRef } from 'react'

import { PreviewStatus } from '@/features/documents/document-render'
import type {
  BrowserPlanned,
  ServerPicture,
} from '@/features/documents/document-render'
import {
  engineStatusOf,
  startSourceOf,
} from '@/features/documents/engine-drawing'
import type {
  EngineStatus as PictureStatus,
  StartSource,
} from '@/features/documents/engine-drawing'
import { drawSteps, reportDrawTiming } from '@/features/documents/draw-timings'
import type { DrawTiming } from '@/features/documents/draw-timings'
import { documentPictureUrl } from '@/features/documents/image-urls'
import { LatestDraw } from '@/features/documents/latest-draw'
import type { PictureAddress } from '@/features/documents/image-urls'
import { enginePictures } from '@/features/documents/picture-loader'
import { DrawTo, drawOnScreen } from '@/features/documents/screen-drawing'
import type { ScreenDrawn } from '@/features/documents/screen-drawing'
import {
  drawAfter,
  followSurface,
  letSurfaceGo,
  showOnSurface,
  surfaceUse,
} from '@/features/documents/surface-showing'
import type { ScreenView } from '@/features/documents/screen-tiles'
import { refreshServerPicture } from '@/features/documents/server-picture-sync'
import { useBrowserPlanned } from '@/features/documents/use-browser-plan'
import { useEngineThumbnails } from '@/features/documents/use-engine-thumbnails'
import { useScreenView } from '@/features/documents/use-screen-view'
import type { StepView } from '@/features/overlay/step-view'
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
import { useEngineSurfaceStore } from '@/store/engine-surface-store'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'

const DRAW_FAILED = 'The browser could not draw the picture.'

/** One draw at a time for each document or workflow, the latest asked for (section 11 of the browser preview to-do). */
const LATEST_DRAWS = new LatestDraw()

/** Asks the server for its picture through a step and keeps it in the browser picture store, until `signal` aborts. */
export type ServerPictureRefresh = (
  throughStepId: string,
  signal: AbortSignal,
) => Promise<void>

/**
 * Asks the server for the picture through the last step the browser cannot
 * draw, once the document or workflow is saved (`settled`), unless it has
 * that picture already (decisions 5 and 37 of the browser preview to-do).
 * It waits while edits are being saved, as the server can only draw what it
 * has. `refresh` keeps its identity while what it asks for stays the same.
 */
export function useServerPictureLoading(
  id: string,
  drawing: boolean,
  settled: boolean,
  planned: BrowserPlanned | undefined,
  refresh: ServerPictureRefresh,
): void {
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
    const have = useBrowserPictureStore.getState().serverPictures[id]
    if (have?.key === key && have.throughStepId === throughStepId) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void refresh(throughStepId, controller.signal)
    }, PREVIEW_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [id, drawing, settled, key, throughStepId, refresh])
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
 * Reports a timed draw once the page has put its picture on screen. The
 * tiles draw the frame, and React anything laid out anew for it, before the
 * browser runs its next task, so the time from handing the frame over until
 * that task is what showing it took.
 */
function reportOnceShown(timing: DrawTiming, handed: number): void {
  setTimeout(() => {
    reportDrawTiming(drawSteps(timing, performance.now() - handed))
  }, 0)
}

/** The picture a canvas is drawing, and the signal that drops its draws once it stops. */
interface DrawSession {
  id: string
  controller: AbortController
}

/** What a canvas draws its picture from, as React last gave it. */
interface DrawingInputs {
  planned: BrowserPlanned
  server: ServerPicture | undefined
  screen: ScreenView | undefined
  pictureUrl: PictureAddress
}

/** The signals that end a drawing: `kept` aborts when the canvas stops drawing the picture, `superseded` when a newer change of it is to be drawn. */
interface DrawSignals {
  kept: AbortSignal
  superseded: AbortSignal
}

/** The plan to draw now, with the strokes being drawn on it, and where its picture starts; undefined, with the reason shown, when it cannot be drawn yet. */
function drawableNow(
  id: string,
  { planned, server, pictureUrl }: DrawingInputs,
):
  | { plan: BrowserRenderPlan; start: StartSource; strokes: boolean }
  | undefined {
  const store = useBrowserPictureStore.getState()
  if (planned.plan === undefined) {
    store.setEngineStatus(
      id,
      PreviewStatus.Failed,
      planned.error ?? DRAW_FAILED,
    )
    return undefined
  }
  const plan = drawnPlan(planned.plan, store.liveStrokes[id])
  const start = startSourceOf(pictureUrl, plan, server)
  if (start === undefined) {
    const status = engineStatusOf(plan, server)
    store.setEngineStatus(id, status.status, status.error)
    return undefined
  }
  return { plan, start, strokes: plan !== planned.plan }
}

/** What a drawing is of, besides its pixels. */
interface DrawnOf {
  status: PictureStatus
  /** Whether strokes being drawn are on it. */
  strokes: boolean
  view: StepView | undefined
}

/** Hands what was drawn to what shows it: a frame of tiles to the browser picture store, which the tiles on the page draw it from, or the engine's canvas to the page. */
function showDrawn(id: string, drawn: ScreenDrawn, of: DrawnOf): void {
  const store = useBrowserPictureStore.getState()
  switch (drawn.to) {
    case DrawTo.Tiles:
      store.setEnginePreview(id, {
        ...of.status,
        frame: drawn.frame,
        ...(of.strokes ? { strokes: true } : {}),
      })
      return
    case DrawTo.Surface:
      showOnSurface(id, drawn, of.view)
      store.setEngineStatus(id, of.status.status, of.status.error)
      return
    case undefined:
      useEngineSurfaceStore.getState().refuse(drawn.layout.key)
  }
}

/**
 * Draws the picture of `id` as it is now, with the strokes being drawn on
 * it, and shows it: as a frame of tiles, or on the engine's canvas on the
 * page when `to` and what that canvas shows allow (`drawOnScreen`). It
 * waits for the draw running before it, and is never started if
 * `superseded` aborts meanwhile. Gives what it drew once that is shown, or
 * undefined when it drew nothing.
 */
async function drawPicture(
  id: string,
  inputs: DrawingInputs,
  { kept, superseded }: DrawSignals,
  to: DrawTo,
): Promise<ScreenDrawn | undefined> {
  const client = renderEngine.client()
  if (client === undefined) return undefined
  const drawable = drawableNow(id, inputs)
  if (drawable === undefined) return undefined
  const { plan, start, strokes } = drawable
  const { planned, server, screen } = inputs
  const status = engineStatusOf(plan, server)
  let timing: DrawTiming | undefined
  const timed = useUiStore.getState().debug
    ? (took: DrawTiming): void => {
        timing = took
      }
    : undefined
  try {
    const drawn = await LATEST_DRAWS.run(
      id,
      AbortSignal.any([superseded, kept]),
      (sent) => {
        const shown = useBrowserPictureStore.getState().engineFrames[id]
        return drawOnScreen(
          {
            plan,
            view: planned.view,
            start,
            ...(screen === undefined ? {} : { screen }),
            ...(shown === undefined ? {} : { shown }),
          },
          surfaceUse(id, to),
          client,
          enginePictures,
          kept,
          timed,
          sent,
        )
      },
    )
    if (drawn === undefined || kept.aborted) return undefined
    const handed = performance.now()
    showDrawn(id, drawn, { status, strokes, view: planned.view })
    if (timing !== undefined) reportOnceShown(timing, handed)
    return drawn
  } catch (error) {
    if (kept.aborted) return undefined
    useBrowserPictureStore
      .getState()
      .setEngineStatus(
        id,
        PreviewStatus.Failed,
        errorMessage(error, DRAW_FAILED),
      )
    return undefined
  }
}

/** Calls `changed` each time the strokes being drawn on `id` change, until the returned function is called. */
function followLiveStrokes(id: string, changed: () => void): () => void {
  let last = useBrowserPictureStore.getState().liveStrokes[id]
  return useBrowserPictureStore.subscribe((state) => {
    const next = state.liveStrokes[id]
    if (next === last) return
    last = next
    changed()
  })
}

/**
 * Draws the plan with the engine for the view on screen and shows it,
 * keeping the last frame while it draws or when it fails. The tiles of the
 * frame on screen are kept, so a picture it shows already is not drawn again
 * and a move of the view draws only the tiles newly on screen. The frame is
 * kept in the browser picture store under `id`, a document's or a
 * workflow's; `pictureUrl` says where the server's pictures of it are read.
 *
 * The strokes being drawn on the picture are read from the store and drawn
 * with it each time they change, without React: a pen move reaches the
 * engine straight from the store, and the frame it makes goes straight to
 * the tiles on the page (decision 41 of the browser preview to-do).
 *
 * When the engine's canvas on the page is this picture's to take
 * (`engine-surface-store.ts`), the tiles on top are drawn on it after the
 * first frame, and each change after that is drawn straight on it with
 * nothing read back, until the view moves; the tiles the page keeps are
 * drawn again once the picture rests (`drawAfter`).
 *
 * A change while a draw runs does not throw that draw away: it is shown when
 * it is done, and only the latest change waiting after it is drawn next.
 * Throwing it away left the canvas without a new picture for as long as the
 * pen moved whenever a draw took longer than one pointer move. A draw is
 * dropped only when the canvas stops drawing this picture: it closes, shows
 * another document or workflow, or the engine stops.
 *
 * While debugging (`?debug=true`) each draw is timed step by step and
 * reported once its picture is shown (`draw-timings.ts`).
 */
export function useEngineDrawing(
  id: string,
  drawing: boolean,
  planned: BrowserPlanned | undefined,
  server: ServerPicture | undefined,
  screen: ScreenView | undefined,
  pictureUrl: PictureAddress,
): void {
  const session = useRef<DrawSession | undefined>(undefined)

  useEffect(() => {
    if (!drawing) return
    const controller = new AbortController()
    session.current = { id, controller }
    return () => {
      controller.abort()
      letSurfaceGo(id)
    }
  }, [id, drawing])

  useEffect(() => {
    const current = session.current
    if (!drawing || planned === undefined || current?.id !== id) return
    const kept = current.controller.signal
    const inputs = { planned, server, screen, pictureUrl }
    let superseded = new AbortController()
    let next: ReturnType<typeof setTimeout> | undefined
    const draw = (to: DrawTo = DrawTo.Screen): void => {
      clearTimeout(next)
      superseded.abort()
      superseded = new AbortController()
      const { signal } = superseded
      void drawPicture(id, inputs, { kept, superseded: signal }, to).then(
        (drawn) => {
          if (drawn === undefined || signal.aborted) return
          const after = drawAfter(id, to, drawn, planned.view)
          if (after === undefined) return
          next = setTimeout(() => {
            draw(after.to)
          }, after.afterMs)
        },
      )
    }
    draw()
    const stopStrokes = followLiveStrokes(id, draw)
    const stopSurface = followSurface(id, () => {
      draw(DrawTo.Surface)
    })
    return () => {
      stopStrokes()
      stopSurface()
      clearTimeout(next)
      superseded.abort()
    }
  }, [id, drawing, planned, server, screen, pictureUrl])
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
  const settled = usePipelineStore((state) => {
    const session = documentSession(state, documentId)
    return session !== undefined && session.pending.length === 0
  })
  const refresh = useCallback<ServerPictureRefresh>(
    (throughStepId, signal) =>
      refreshServerPicture(documentId, throughStepId, signal),
    [documentId],
  )
  const pictureUrl = useCallback<PictureAddress>(
    (key) => documentPictureUrl(documentId, key),
    [documentId],
  )
  useServerPictureLoading(documentId, drawing, settled, planned, refresh)
  useEngineDrawing(documentId, drawing, planned, server, screen, pictureUrl)
  useEngineThumbnails(documentId, drawing)
}
