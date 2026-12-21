import type { PictureSize } from '@/features/pipeline/canvas'
import { nodeKey } from '@/features/render-engine/passes/node-key'
import {
  areaName,
  checkArea,
  intersectAreas,
  levelSize,
  moveArea,
} from '@/features/render-engine/pictures/level-picture'
import type {
  Area,
  DrawnRegion,
  LeveledPicture,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import { resizedPicture } from '@/features/render-engine/pictures/resized-picture'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type {
  ImageNode,
  MosaicPiece,
} from '@/features/render-engine/render-graph'
import {
  TileAddressSchema,
  pyramidLevels,
  tileName,
  tileRegion,
  tilesOver,
} from '@/lib/images/tile-pyramid'
import type { PyramidLevel, TileAddress } from '@/lib/images/tile-pyramid'

/** An image the browser draws from as tiles: the key the engine keeps its tiles under, and its size. */
export interface TiledImageSource {
  key: string
  size: PictureSize
}

const TILE_SEPARATOR = '@'

/** The key the engine keeps one tile of an image under. */
export function tileKey(imageKey: string, tile: TileAddress): string {
  return `${imageKey}${TILE_SEPARATOR}${tileName(tile)}`
}

/** The image and the tile a tile's key names, or undefined for a key that is not a tile's. */
export function tileOfKey(
  key: string,
): { imageKey: string; tile: TileAddress } | undefined {
  const at = key.lastIndexOf(TILE_SEPARATOR)
  if (at < 0) return undefined
  const tile = TileAddressSchema.safeParse(key.slice(at + 1))
  if (!tile.success) return undefined
  return { imageKey: key.slice(0, at), tile: tile.data }
}

function sameArea(a: Area, b: Area): boolean {
  return (
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height
  )
}

/** A region of one level, from the tiles it covers: the tile itself when it is one whole tile, else the part of each put together. */
function tiledRegion(
  image: TiledImageSource,
  level: number,
  found: PyramidLevel,
  area: Area,
): DrawnRegion {
  const tiles: ImageNode[] = []
  const pieces: MosaicPiece[] = []
  for (const { column, row } of tilesOver(found, area)) {
    const input = tileKey(image.key, { level, column, row })
    const tile = tileRegion(found, column, row)
    const over = intersectAreas(area, tile)
    if (over === undefined) continue
    tiles.push({ kind: RenderNodeKind.Image, key: input })
    if (sameArea(over, area) && sameArea(tile, area)) {
      return {
        nodes: tiles,
        drawn: { key: input, width: over.width, height: over.height },
      }
    }
    const fromTile = moveArea(over, { left: -tile.left, top: -tile.top })
    const inArea = moveArea(over, { left: -area.left, top: -area.top })
    pieces.push({
      input,
      region: fromTile,
      at: { left: inArea.left, top: inArea.top },
    })
  }
  const key = nodeKey(
    image.key,
    RenderNodeKind.Mosaic,
    String(level),
    areaName(area),
  )
  return {
    nodes: [
      ...tiles,
      {
        kind: RenderNodeKind.Mosaic,
        key,
        width: area.width,
        height: area.height,
        pieces,
      },
    ],
    drawn: { key, width: area.width, height: area.height },
  }
}

function pyramidLevel(
  image: TiledImageSource,
  level: number,
  found: PyramidLevel,
): LevelPicture {
  const drawn = { width: found.width, height: found.height }
  return {
    size: image.size,
    drawn,
    region(area) {
      checkArea(drawn, area)
      return tiledRegion(image, level, found, area)
    },
  }
}

/**
 * An image kept as a tile pyramid (decisions 4 and 27 of the browser preview
 * to-do), drawn at a level from that level's tiles, each tile an image node
 * sent only if the engine asks for it. A level past the pyramid's smallest is
 * that smallest level shrunk.
 */
export function tiledImage(image: TiledImageSource): LeveledPicture {
  const levels = pyramidLevels(image.size)
  const last = levels.length - 1
  return {
    size: image.size,
    at(level) {
      const found = levels[Math.min(level, last)]
      if (found === undefined) {
        throw new RangeError(`The image has no level ${level}.`)
      }
      const picture = pyramidLevel(image, Math.min(level, last), found)
      if (level <= last) return picture
      return resizedPicture(picture, levelSize(image.size, level))
    },
  }
}
