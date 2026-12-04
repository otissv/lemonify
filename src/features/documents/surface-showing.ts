import { DrawTo } from '@/features/documents/screen-drawing'
import type {
  ScreenDrawn,
  SurfaceUse,
} from '@/features/documents/screen-drawing'
import type { StepView } from '@/features/overlay/step-view'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import {
  surfaceShows,
  useEngineSurfaceStore,
} from '@/store/engine-surface-store'

/**
 * How long a picture rests after its last frame on the engine's canvas
 * before the tiles the page keeps are drawn again, for what shows them: the
 * Navigator, the eyedropper, and the canvas once the view moves (decisions
 * 45 and 46 of the browser preview to-do).
 */
export const SURFACE_REFRESH_MS = 150

/** How a drawing of `id` may use the engine's canvas: only when the canvas is `id`'s to take, and knowing what it shows of it now. */
export function surfaceUse(id: string, to: DrawTo): SurfaceUse {
  const surface = useEngineSurfaceStore.getState()
  if (surface.claims[0] !== id || surface.element === undefined)
    return { to: DrawTo.Tiles }
  const { showing } = surface
  return showing?.of === id ? { to, showing } : { to }
}

/** Shows the engine's canvas on the page once the frame just drawn on it has reached the screen, which takes the browser a frame or two after the engine is done. */
function revealSoon(of: string, layout: string): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      useEngineSurfaceStore.getState().reveal(of, layout)
    })
  })
}

function sameKeys(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false
  for (const key of a) if (!b.has(key)) return false
  return true
}

/** Notes what a drawing put on the engine's canvas, unless the canvas showed just that already, and has the page show the canvas once the frame is on screen. */
export function showOnSurface(
  id: string,
  drawn: Extract<ScreenDrawn, { to: typeof DrawTo.Surface }>,
  view: StepView | undefined,
): void {
  const surface = useEngineSurfaceStore.getState()
  const { layout, keys } = drawn
  const unchanged =
    surfaceShows(surface, id, layout.key, view) &&
    surface.showing !== undefined &&
    sameKeys(surface.showing.keys, keys)
  if (!unchanged) surface.drew({ of: id, layout, view, keys })
  if (!useEngineSurfaceStore.getState().visible) revealSoon(id, layout.key)
}

/** Whether the engine's canvas is `id`'s to take and should be laid out for this drawing: it is not yet, and the engine did not turn the layout down. */
function wantsSurface(
  id: string,
  layout: string,
  view: StepView | undefined,
): boolean {
  const surface = useEngineSurfaceStore.getState()
  return (
    surface.claims[0] === id &&
    surface.element !== undefined &&
    surface.refused !== layout &&
    !surfaceShows(surface, id, layout, view)
  )
}

/**
 * What to draw once a drawing is shown, and when (decision 45). Tiles drawn
 * while the engine's canvas is free to show them are drawn on it next, so
 * the frames after them need no reading back. A frame drawn on the canvas
 * of its own accord leaves the tiles the page keeps behind, so they are
 * drawn again once the picture rests. Tiles are drawn at once when the
 * engine could not show the canvas.
 */
export function drawAfter(
  id: string,
  to: DrawTo,
  drawn: ScreenDrawn,
  view: StepView | undefined,
): { to: DrawTo; afterMs: number } | undefined {
  switch (drawn.to) {
    case DrawTo.Tiles:
      return wantsSurface(id, drawn.layout.key, view)
        ? { to: DrawTo.Surface, afterMs: 0 }
        : undefined
    case DrawTo.Surface:
      return to === DrawTo.Screen
        ? { to: DrawTo.Tiles, afterMs: SURFACE_REFRESH_MS }
        : undefined
    case undefined:
      return { to: DrawTo.Tiles, afterMs: 0 }
  }
}

/** Shows nothing of `id` on the engine's canvas any more, if it shows any of it. */
export function letSurfaceGo(id: string): void {
  const surface = useEngineSurfaceStore.getState()
  if (surface.showing?.of !== id) return
  renderEngine.client()?.hide()
  surface.clear()
}

/** Calls `taken` each time the engine's canvas becomes `id`'s to take, and lets the canvas go each time it stops being, until the returned function is called. */
export function followSurface(id: string, taken: () => void): () => void {
  const isMine = (): boolean => {
    const { claims, element } = useEngineSurfaceStore.getState()
    return claims[0] === id && element !== undefined
  }
  let mine = isMine()
  return useEngineSurfaceStore.subscribe(() => {
    const now = isMine()
    if (now === mine) return
    mine = now
    if (now) taken()
    else letSurfaceGo(id)
  })
}
