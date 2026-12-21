import type { EngineFrame } from '@/features/documents/document-render'
import type { DrawTiming } from '@/features/documents/draw-timings'
import {
  drawTiles,
  planned,
  renderTimed,
  supplyFrom,
} from '@/features/documents/engine-drawing'
import type { DrawInput, Planned } from '@/features/documents/engine-drawing'
import type { PictureLoader } from '@/features/documents/picture-loader'
import {
  surfaceOf,
  topTiles,
  viewLayout,
} from '@/features/documents/surface-layout'
import type { SurfaceLayout } from '@/features/documents/surface-layout'
import { sameStepView } from '@/features/overlay/step-view'
import type { StepView } from '@/features/overlay/step-view'
import { engineRender } from '@/features/pipeline/plan/render-request'
import type { RenderEngineClient } from '@/features/render-engine/render-engine-client'
import type { SurfaceShowing } from '@/store/engine-surface-store'

/** Where a drawing for the screen goes. */
export const DrawTo = {
  /** The engine's canvas on the page when it shows the picture laid out this way already, else tiles. */
  Screen: 'screen',
  /** Tiles read back for the page to draw, whatever the engine's canvas shows. */
  Tiles: 'tiles',
  /** The engine's canvas on the page, however it was laid out before. */
  Surface: 'surface',
} as const

export type DrawTo = (typeof DrawTo)[keyof typeof DrawTo]

/** How a drawing may use the engine's canvas on the page (decision 41). */
export interface SurfaceUse {
  to: DrawTo
  /** What the engine's canvas shows of this picture now, when it shows any of it. */
  showing?: Pick<SurfaceShowing, 'layout' | 'view' | 'keys'>
}

/** What a drawing for the screen made: a frame of tiles, or the tiles on top drawn on the engine's canvas, or neither when the engine could not show them there. Each with how the tiles on top are laid out. */
export type ScreenDrawn =
  | { to: typeof DrawTo.Tiles; frame: EngineFrame; layout: SurfaceLayout }
  | {
      to: typeof DrawTo.Surface
      layout: SurfaceLayout
      /** The keys of the pictures the canvas shows now. */
      keys: ReadonlySet<string>
    }
  | { to: undefined; layout: SurfaceLayout }

/**
 * Draws the planned picture's tiles on top on the engine's canvas on the
 * page, with nothing read back. While the canvas is laid out as before, the
 * pictures it shows already are not drawn again, and nothing is asked of
 * the engine when it shows them all. Gives the keys of the pictures it
 * shows now, or undefined when the engine could not show them.
 */
async function drawSurface(
  plan: Planned,
  layout: SurfaceLayout,
  showing: SurfaceUse['showing'],
  client: RenderEngineClient,
  pictures: PictureLoader,
  signal: AbortSignal,
  timed?: (timing: DrawTiming) => void,
  sent?: () => void,
): Promise<ReadonlySet<string> | undefined> {
  const { picture, views, reading } = plan
  const held =
    showing?.layout.key === layout.key ? showing.keys : new Set<string>()
  const top = engineRender(picture, topTiles(views), held)
  const keys = new Set(top.tiles.map(({ key }) => key))
  if (top.request.targets.length === 0) return keys
  const shown = await client.show(
    top.request,
    surfaceOf(layout, top.tiles),
    supplyFrom(reading.pictures, pictures, signal),
    renderTimed(plan, timed),
    sent,
  )
  return shown ? keys : undefined
}

/** Whether a drawing goes on the engine's canvas: when told to, or when the canvas shows this picture laid out this way already. */
function goesOnSurface(
  use: SurfaceUse,
  layout: SurfaceLayout,
  view: StepView | undefined,
): boolean {
  if (use.to !== DrawTo.Screen) return use.to === DrawTo.Surface
  return (
    use.showing?.layout.key === layout.key &&
    sameStepView(use.showing.view, view)
  )
}

/**
 * Draws a plan for the screen, as `drawEnginePicture` does or, when `use`
 * says so, with the tiles on top drawn on the engine's canvas on the page
 * and nothing read back (decision 41): that is how a frame reaches the
 * screen while the picture changes and its layout does not, as while a
 * stroke is drawn. The whole picture small is not drawn then; the tiles the
 * page keeps are drawn again once the changes stop. Gives undefined when
 * `signal` says the picture is no longer wanted. `sent` is told once a
 * drawing on the engine's canvas has sent the engine its request, so the
 * next can be worked out before this one is answered; a drawing of tiles
 * never tells it, since its frame keeps the tiles of the frame shown.
 */
export async function drawOnScreen(
  input: DrawInput,
  use: SurfaceUse,
  client: RenderEngineClient,
  pictures: PictureLoader,
  signal: AbortSignal,
  timed?: (timing: DrawTiming) => void,
  sent?: () => void,
): Promise<ScreenDrawn | undefined> {
  const plan = await planned(input, pictures, signal)
  if (plan === undefined) return undefined
  const layout = viewLayout(plan.picture.size, topTiles(plan.views))
  if (!goesOnSurface(use, layout, input.view)) {
    const frame = await drawTiles(input, plan, client, pictures, signal, timed)
    return frame === undefined ? undefined : { to: DrawTo.Tiles, frame, layout }
  }
  const keys = await drawSurface(
    plan,
    layout,
    use.showing,
    client,
    pictures,
    signal,
    timed,
    sent,
  )
  if (signal.aborted) return undefined
  return keys === undefined
    ? { to: undefined, layout }
    : { to: DrawTo.Surface, layout, keys }
}
