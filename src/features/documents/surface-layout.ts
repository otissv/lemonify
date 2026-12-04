import type { PictureSize } from '@/features/pipeline/canvas'
import type { EngineView } from '@/features/pipeline/plan/render-request'
import { levelSize } from '@/features/render-engine/pictures/level-picture'
import type { Area } from '@/features/render-engine/pictures/level-picture'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import type { Surface } from '@/features/render-engine/surface'
import { levelGrid, tileRegion } from '@/lib/images/tile-pyramid'

/**
 * Where the engine's canvas lies over a picture (decision 41 of the browser
 * preview to-do): over the tiles shown on top, the sharp ones on screen or
 * else the whole picture small, as one rectangle of their level.
 */
export interface SurfaceLayout {
  /** Names the layout: two with the same key lie over the same part of the same level. */
  key: string
  level: number
  /** The picture's size at that level. */
  drawn: PictureSize
  /** The part of the level the tiles cover together. */
  area: Area
}

/** The tiles of one level, by the part of it each covers. */
interface LevelTiles {
  level: number
  drawn: PictureSize
  tiles: ReadonlyArray<{ area: Area }>
}

function around(areas: ReadonlyArray<Area>): Area {
  const [first] = areas
  if (first === undefined) {
    throw new RenderPlanError('A picture is shown by at least one tile.')
  }
  let { left, top } = first
  let right = left + first.width
  let bottom = top + first.height
  for (const area of areas) {
    left = Math.min(left, area.left)
    top = Math.min(top, area.top)
    right = Math.max(right, area.left + area.width)
    bottom = Math.max(bottom, area.top + area.height)
  }
  return { left, top, width: right - left, height: bottom - top }
}

function layoutOf(
  level: number,
  drawn: PictureSize,
  areas: ReadonlyArray<Area>,
): SurfaceLayout {
  const area = around(areas)
  const key = [
    level,
    drawn.width,
    drawn.height,
    area.left,
    area.top,
    area.width,
    area.height,
  ].join('/')
  return { key, level, drawn, area }
}

/** Where the engine's canvas lies to show these tiles. */
export function tilesLayout(tiles: LevelTiles): SurfaceLayout {
  return layoutOf(
    tiles.level,
    tiles.drawn,
    tiles.tiles.map(({ area }) => area),
  )
}

/** Where the engine's canvas lies to show a view of a picture of this size, before any of it is drawn. */
export function viewLayout(size: PictureSize, view: EngineView): SurfaceLayout {
  const drawn = levelSize(size, view.level)
  const grid = levelGrid(drawn)
  return layoutOf(
    view.level,
    drawn,
    view.tiles.map(({ column, row }) => tileRegion(grid, column, row)),
  )
}

/** The tiles shown on top: the sharp ones on screen, or else the whole picture small. */
export function topTiles<Tiles>(frame: {
  overview: Tiles
  detail?: Tiles
}): Tiles {
  return frame.detail ?? frame.overview
}

/** What the engine's canvas shows for a layout: each tile by its key, placed from the layout's top left corner. */
export function surfaceOf(
  layout: SurfaceLayout,
  tiles: ReadonlyArray<{ area: Area; key: string }>,
): Surface {
  return {
    width: layout.area.width,
    height: layout.area.height,
    places: tiles.map(({ area, key }) => ({
      key,
      left: area.left - layout.area.left,
      top: area.top - layout.area.top,
    })),
  }
}
