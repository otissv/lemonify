import type { PictureSize } from '@/features/pipeline/canvas'
import type { EngineView } from '@/features/pipeline/plan/render-request'
import { levelSize } from '@/features/render-engine/pictures/level-picture'
import { visibleRect } from '@/features/viewport/viewport'
import type { ViewFrame, Viewport } from '@/features/viewport/viewport'
import {
  levelForDensity,
  levelGrid,
  overviewLevel,
  tilesOver,
} from '@/lib/images/tile-pyramid'
import type { PyramidRegion, TileAddress } from '@/lib/images/tile-pyramid'

/** How the canvas shows the picture: the view and the window it is seen through. */
export interface ScreenView {
  viewport: Viewport
  frame: ViewFrame
}

/** What the engine draws of a picture for the screen: the whole of it small, and the part on screen as sharp as the screen shows it. */
export interface EngineViews {
  overview: EngineView
  /** Undefined when the whole picture small is as sharp as the screen needs. */
  detail?: EngineView
}

function tilesAt(
  level: number,
  drawn: PictureSize,
  area: PyramidRegion,
): TileAddress[] {
  const tiles: TileAddress[] = []
  for (const { column, row } of tilesOver(levelGrid(drawn), area)) {
    tiles.push({ level, column, row })
  }
  return tiles
}

/** The part of the picture at a level the window shows, in whole pixels of that level. */
function shownArea(screen: ScreenView, drawn: PictureSize): PyramidRegion {
  const rect = visibleRect(screen.viewport, screen.frame)
  const left = Math.floor(Math.max(0, rect.x) * drawn.width)
  const top = Math.floor(Math.max(0, rect.y) * drawn.height)
  const right = Math.ceil(Math.min(1, rect.x + rect.width) * drawn.width)
  const bottom = Math.ceil(Math.min(1, rect.y + rect.height) * drawn.height)
  return { left, top, width: right - left, height: bottom - top }
}

/**
 * The tiles the engine draws for the canvas (decisions 27 and 28 of the
 * browser preview to-do): the whole picture in one tile, shown at once and
 * under the rest while panning, and the tiles on screen from the smallest
 * level with a pixel for every device pixel the screen shows, up to full
 * size. Before the window is measured, only the whole picture.
 */
export function engineViews(
  size: PictureSize,
  screen: ScreenView | undefined,
): EngineViews {
  const overview = overviewLevel(size)
  const overviewView = {
    level: overview,
    tiles: tilesAt(overview, levelSize(size, overview), {
      left: 0,
      top: 0,
      ...levelSize(size, overview),
    }),
  }
  if (screen === undefined) return { overview: overviewView }
  const level = levelForDensity(size, screen.viewport.zoom)
  if (level >= overview) return { overview: overviewView }
  const drawn = levelSize(size, level)
  return {
    overview: overviewView,
    detail: { level, tiles: tilesAt(level, drawn, shownArea(screen, drawn)) },
  }
}
