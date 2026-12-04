import { useLayoutEffect, useRef } from 'react'

import type {
  ShownFrame,
  TilePlaces,
} from '@/features/documents/document-render'
import { tileBitmap } from '@/features/documents/engine-frame'
import type { PictureSize } from '@/features/pipeline/canvas'
import type { Area } from '@/features/render-engine/pictures/level-picture'
import type { TileAddress } from '@/lib/images/tile-pyramid'
import { cn } from '@/lib/utils'
import { useBrowserPictureStore } from '@/store/browser-picture-store'

const PERCENT = 100

/** A closed bitmap has no pixels left to draw; a newer frame replaced it. */
function isClosed(bitmap: ImageBitmap): boolean {
  return bitmap.width === 0 || bitmap.height === 0
}

function share(part: number, whole: number): string {
  return `${(part / whole) * PERCENT}%`
}

function drawOn(element: HTMLCanvasElement, bitmap: ImageBitmap): void {
  if (element.width !== bitmap.width) element.width = bitmap.width
  if (element.height !== bitmap.height) element.height = bitmap.height
  const context = element.getContext('2d')
  if (context === null) return
  context.clearRect(0, 0, bitmap.width, bitmap.height)
  context.drawImage(bitmap, 0, 0)
}

/**
 * Keeps a canvas showing the latest frame of one tile of `of`: draws the
 * one the store has now, then each new one the moment the store is given
 * it, until the returned function is called. A frame of the tile is drawn
 * once, and a freed one not at all.
 */
function followTile(
  element: HTMLCanvasElement,
  of: string,
  place: TileAddress,
): () => void {
  let drawn: ImageBitmap | undefined
  const draw = (): void => {
    const frame = useBrowserPictureStore.getState().engineFrames[of]
    const bitmap = frame === undefined ? undefined : tileBitmap(frame, place)
    if (bitmap === undefined || bitmap === drawn || isClosed(bitmap)) return
    drawn = bitmap
    drawOn(element, bitmap)
  }
  draw()
  return useBrowserPictureStore.subscribe(draw)
}

interface TileCanvasProps {
  /** The document or workflow whose frames it draws. */
  of: string
  /** Where the tile is among the tiles of its level. */
  place: TileAddress
  /** Where the tile is in its level. */
  area: Area
  /** The size of that level, which the picture's box stands for. */
  drawn: PictureSize
}

/**
 * One tile, on a canvas element of its own resolution, placed over its part
 * of the picture's box. The element is kept while the tile is on screen and
 * draws each new frame of the tile itself, straight from the browser picture
 * store, so a new frame costs React nothing (decision 41 of the browser
 * preview to-do). It is sized again only when the picture's size changes,
 * since sizing a canvas makes its pixels again.
 */
function TileCanvas({
  of,
  place,
  area,
  drawn,
}: TileCanvasProps): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const { level, column, row } = place

  useLayoutEffect(() => {
    const element = ref.current
    if (element === null) return
    return followTile(element, of, { level, column, row })
  }, [of, level, column, row])

  return (
    <canvas
      ref={ref}
      data-slot="picture-tile"
      className="absolute"
      style={{
        left: share(area.left, drawn.width),
        top: share(area.top, drawn.height),
        width: share(area.width, drawn.width),
        height: share(area.height, drawn.height),
      }}
    />
  )
}

interface TileLayerProps {
  of: string
  places: TilePlaces
}

/** The tiles of one level, each over its part of the picture, each known by where it is in the level, so a tile keeps its canvas from one picture to the next. */
function TileLayer({ of, places }: TileLayerProps): React.JSX.Element {
  return (
    <>
      {places.tiles.map(({ tile, area }) => (
        <TileCanvas
          key={`${tile.level}/${tile.column}/${tile.row}`}
          of={of}
          place={tile}
          area={area}
          drawn={places.drawn}
        />
      ))}
    </>
  )
}

interface FrameImageProps {
  /** The document or workflow whose frames the browser picture store keeps. */
  of: string
  /** How the frame is laid out. */
  shown: ShownFrame
  /** What the picture is, for assistive technology. */
  name: string
  className?: string
}

/**
 * A picture the browser engine drew (decision 27 of the browser preview
 * to-do), as a box the page scales like an image: the whole picture small
 * fills it, and the tiles on screen, drawn as sharp as the screen shows
 * them, lie over it, each over its part. Every tile is copied onto a canvas
 * of its own, so the same frame can be shown in several places, such as the
 * canvas and the Navigator. React lays the tiles out; what they show is
 * drawn by each as the frames come (decision 41).
 */
export function FrameImage({
  of,
  shown,
  name,
  className,
}: FrameImageProps): React.JSX.Element {
  return (
    <div
      role="img"
      aria-label={name}
      data-slot="picture"
      data-picture-key={shown.picture}
      className={cn('relative overflow-hidden select-none', className)}
    >
      <TileLayer of={of} places={shown.overview} />
      {shown.detail === undefined ? null : (
        <TileLayer of={of} places={shown.detail} />
      )}
    </div>
  )
}
