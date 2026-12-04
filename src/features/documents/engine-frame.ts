import type {
  EngineFrame,
  FrameTiles,
  ShownFrame,
  TilePlaces,
} from '@/features/documents/document-render'
import { sameStepView } from '@/features/overlay/step-view'
import type { PictureSize } from '@/features/pipeline/canvas'
import type { Area } from '@/features/render-engine/pictures/level-picture'
import type { TileAddress } from '@/lib/images/tile-pyramid'

function placesOf(tiles: FrameTiles): TilePlaces {
  return {
    level: tiles.level,
    drawn: tiles.drawn,
    tiles: tiles.tiles.map(({ tile, area }) => ({ tile, area })),
  }
}

/** What the page lays out of a frame, named `picture`: its size, its tiles' places and the step picture it is. */
export function shownFrameOf(frame: EngineFrame, picture: string): ShownFrame {
  return {
    picture,
    size: frame.size,
    overview: placesOf(frame.overview),
    ...(frame.detail === undefined ? {} : { detail: placesOf(frame.detail) }),
    ...(frame.view === undefined ? {} : { view: frame.view }),
  }
}

function sameSize(a: PictureSize, b: PictureSize): boolean {
  return a.width === b.width && a.height === b.height
}

function sameTile(a: TileAddress, b: TileAddress): boolean {
  return a.level === b.level && a.column === b.column && a.row === b.row
}

function sameArea(a: Area, b: Area): boolean {
  return (
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height
  )
}

function samePlaces(
  a: TilePlaces | undefined,
  b: TilePlaces | undefined,
): boolean {
  if (a === undefined || b === undefined) return a === b
  if (a.level !== b.level || !sameSize(a.drawn, b.drawn)) return false
  if (a.tiles.length !== b.tiles.length) return false
  return a.tiles.every((place, index) => {
    const other = b.tiles[index]
    return (
      other !== undefined &&
      sameTile(place.tile, other.tile) &&
      sameArea(place.area, other.area)
    )
  })
}

/** Whether the page lays two frames out the same, so nothing of it needs drawing again by React. */
export function sameShown(a: ShownFrame, b: ShownFrame): boolean {
  return (
    a.picture === b.picture &&
    sameSize(a.size, b.size) &&
    sameStepView(a.view, b.view) &&
    samePlaces(a.overview, b.overview) &&
    samePlaces(a.detail, b.detail)
  )
}

/** The frame of the tile at this place, at either level; undefined when the frame has no such tile. */
export function tileBitmap(
  frame: EngineFrame,
  place: TileAddress,
): ImageBitmap | undefined {
  for (const level of [frame.overview, frame.detail]) {
    if (level === undefined || level.level !== place.level) continue
    for (const { tile, key } of level.tiles) {
      if (sameTile(tile, place)) return frame.bitmaps.get(key)
    }
  }
  return undefined
}
