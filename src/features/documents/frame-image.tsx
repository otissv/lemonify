import { useLayoutEffect, useRef } from 'react'

import type {
  EngineFrame,
  FrameTiles,
} from '@/features/documents/document-render'
import type { PictureSize } from '@/features/pipeline/canvas'
import type { Area } from '@/features/render-engine/pictures/level-picture'
import { cn } from '@/lib/utils'

const PERCENT = 100

/** A closed bitmap has no pixels left to draw; a newer frame replaced it. */
function isClosed(bitmap: ImageBitmap): boolean {
  return bitmap.width === 0 || bitmap.height === 0
}

function share(part: number, whole: number): string {
  return `${(part / whole) * PERCENT}%`
}

interface TileCanvasProps {
  bitmap: ImageBitmap | undefined
  /** Where the tile is in its level. */
  area: Area
  /** The size of that level, which the picture's box stands for. */
  drawn: PictureSize
}

/**
 * One tile, on a canvas element of its own resolution, placed over its part
 * of the picture's box. The element is kept while the tile is on screen and
 * each new picture of the tile drawn on it; it is sized again only when the
 * picture's size changes, since sizing a canvas makes its pixels again.
 */
function TileCanvas({
  bitmap,
  area,
  drawn,
}: TileCanvasProps): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)

  useLayoutEffect(() => {
    const element = ref.current
    if (element === null || bitmap === undefined || isClosed(bitmap)) return
    if (element.width !== bitmap.width) element.width = bitmap.width
    if (element.height !== bitmap.height) element.height = bitmap.height
    const context = element.getContext('2d')
    if (context === null) return
    context.clearRect(0, 0, bitmap.width, bitmap.height)
    context.drawImage(bitmap, 0, 0)
  }, [bitmap])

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
  tiles: FrameTiles
  bitmaps: ReadonlyMap<string, ImageBitmap>
}

/** The tiles of one level, each over its part of the picture, each known by where it is in the level, so a tile keeps its canvas from one picture to the next. */
function TileLayer({ tiles, bitmaps }: TileLayerProps): React.JSX.Element {
  return (
    <>
      {tiles.tiles.map(({ key, tile, area }) => (
        <TileCanvas
          key={`${tile.level}/${tile.column}/${tile.row}`}
          bitmap={bitmaps.get(key)}
          area={area}
          drawn={tiles.drawn}
        />
      ))}
    </>
  )
}

interface FrameImageProps {
  frame: EngineFrame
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
 * canvas and the Navigator.
 */
export function FrameImage({
  frame,
  name,
  className,
}: FrameImageProps): React.JSX.Element {
  return (
    <div
      role="img"
      aria-label={name}
      data-slot="picture"
      data-picture-key={frame.key}
      className={cn('relative overflow-hidden select-none', className)}
    >
      <TileLayer tiles={frame.overview} bitmaps={frame.bitmaps} />
      {frame.detail === undefined ? null : (
        <TileLayer tiles={frame.detail} bitmaps={frame.bitmaps} />
      )}
    </div>
  )
}
