import { SEE_THROUGH } from '@/features/render-engine/pictures/fill-picture'
import type { LayerSettings } from '@/features/pipeline/layer'
import { layerPlacement, layerSize } from '@/features/pipeline/layer-geometry'
import type { Point, Size } from '@/features/pipeline/layer-geometry'
import { compositePass } from '@/features/render-engine/passes/composite-pass'
import {
  intersectAreas,
  levelScale,
  moveArea,
  wholeArea,
} from '@/features/render-engine/pictures/level-picture'
import type {
  Area,
  LeveledPicture,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import { resizedPicture } from '@/features/render-engine/pictures/resized-picture'
import {
  rotatedPicture,
  turnedSize,
} from '@/features/render-engine/pictures/rotated-picture'
import { ColourEncoding } from '@/features/render-engine/programs'
import { isWholeTurn } from '@/lib/angle'
import { levelForDensity } from '@/lib/images/tile-pyramid'

/** A length of the full-size picture at a level's scale, at least a pixel. */
export function atScale(length: number, scale: number): number {
  return Math.max(1, Math.round(length * scale))
}

export function sizeAtScale(size: Size, scale: number): Size {
  return {
    width: atScale(size.width, scale),
    height: atScale(size.height, scale),
  }
}

/** Where the turned layer's corner lands at the level's scale, keeping its centre where the full-size placement puts it, so a size rounded at that scale does not move it. */
function placedAtScale(
  at: Point,
  full: Size,
  drawn: Size,
  scale: number,
): Point {
  return {
    left: Math.round((at.left + full.width / 2) * scale - drawn.width / 2),
    top: Math.round((at.top + full.height / 2) * scale - drawn.height / 2),
  }
}

/**
 * The level of a layer's picture to draw it from: at full size the picture
 * itself, as the server does (decision 26 of the browser preview to-do);
 * smaller, the smallest level with as many pixels as it is drawn at, so
 * nothing is enlarged and little is read (decision 27).
 */
export function sourceLevel(source: Size, drawn: Size, level: number): number {
  if (level === 0) return 0
  const density = Math.max(
    drawn.width / source.width,
    drawn.height / source.height,
  )
  return levelForDensity(source, density)
}

/** A layer's picture sized to `sized` at a level's scale and turned, as one Sharp pipeline sizes and turns it, so it stays premultiplied between the two. */
function turnedLayer(
  image: LeveledPicture,
  sized: Size,
  rotation: number,
  level: number,
): LevelPicture {
  const drawnSize = sizeAtScale(sized, levelScale(level))
  const source = image.at(sourceLevel(image.size, drawnSize, level))
  const turns = !isWholeTurn(rotation)
  const resized = resizedPicture(
    source,
    drawnSize,
    turns ? ColourEncoding.Premultiplied : ColourEncoding.Straight,
  )
  return rotatedPicture(
    resized,
    rotation,
    resized === source ? ColourEncoding.Straight : ColourEncoding.Premultiplied,
    SEE_THROUGH,
  )
}

/**
 * A turned picture at a level smaller than full size, turned one level finer
 * and shrunk to the size it is turned to at its own level, as the server's
 * picture is turned at full size and then shrunk (decision 26): turning a
 * picture drawn small blurs it more than shrinking a turned one does. A
 * picture that is not turned, or is at full size, is drawn as it is.
 */
export function turnedFinely(
  rotation: number,
  level: number,
  turnedAt: (level: number) => LevelPicture,
): LevelPicture {
  const direct = turnedAt(level)
  if (isWholeTurn(rotation) || level === 0) return direct
  return resizedPicture(
    turnedAt(level - 1),
    direct.drawn,
    ColourEncoding.Straight,
  )
}

/**
 * A layer's picture put on another as the server does (`compositeImage`):
 * sized by its fit and scale and turned, worked out at full size, then drawn
 * at the level's scale; faded and blended on. The resize and the turn are one
 * Sharp pipeline, so the picture stays premultiplied between them. A region
 * reads only the part of the layer over it; the picture under it is itself
 * when none of the layer is over it.
 */
export function placeLayer(
  canvas: LevelPicture,
  image: LeveledPicture,
  settings: LayerSettings,
  level: number,
): LevelPicture {
  const scale = levelScale(level)
  const sized = layerSize(canvas.size, image.size, settings.fit, settings.scale)
  const turned = turnedSize(sized, settings.rotation)
  const at = layerPlacement(
    canvas.size,
    turned,
    settings.anchor,
    settings.x,
    settings.y,
  )
  const placed = turnedFinely(settings.rotation, level, (at) =>
    turnedLayer(image, sized, settings.rotation, at),
  )
  return layerOn(
    canvas,
    placed,
    placedAtScale(at, turned, placed.drawn, scale),
    settings,
  )
}

/**
 * A layer's picture, sized and turned at the level, put on the canvas with
 * its top left pixel at `drawnAt`, as the server puts a layer on: faded and
 * blended on, what hangs over the edge cut off. A region reads only the part
 * of the layer over it; the picture under it is itself when none of the
 * layer is over it, and the canvas is itself when none is over it at all.
 */
export function layerOn(
  canvas: LevelPicture,
  placed: LevelPicture,
  drawnAt: Point,
  settings: Pick<LayerSettings, 'opacity' | 'blend'>,
): LevelPicture {
  const layerArea: Area = { ...drawnAt, ...placed.drawn }
  if (intersectAreas(wholeArea(canvas.drawn), layerArea) === undefined) {
    return canvas
  }
  return {
    size: canvas.size,
    drawn: canvas.drawn,
    region(area) {
      const base = canvas.region(area)
      const over = intersectAreas(area, layerArea)
      if (over === undefined) return base
      const layer = placed.region(
        moveArea(over, { left: -drawnAt.left, top: -drawnAt.top }),
      )
      const composite = compositePass(base.drawn, layer.drawn, {
        at: { left: over.left - area.left, top: over.top - area.top },
        opacity: settings.opacity,
        blend: settings.blend,
      })
      return {
        nodes: [...base.nodes, ...layer.nodes, composite],
        drawn: {
          key: composite.key,
          width: composite.width,
          height: composite.height,
        },
      }
    },
  }
}
