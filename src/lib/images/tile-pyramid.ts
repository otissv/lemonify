import { z } from 'zod'

/** The side of a tile, in pixels of its level. */
export const TILE_SIZE = 512
/** Red, green, blue and alpha, a byte each. */
export const PYRAMID_CHANNELS = 4

const side = z.number().int().positive()

/** What the browser is told of a picture kept as tiles: the size of the picture itself and the side of its tiles. */
export const PyramidInfoSchema = z.strictObject({
  width: side,
  height: side,
  tileSize: z.literal(TILE_SIZE),
})

export type PyramidInfo = z.output<typeof PyramidInfoSchema>

/** A tile of a pyramid: its level, then its column and row in that level. */
export interface TileAddress {
  level: number
  column: number
  row: number
}

const TILE_NAME = /^(0|[1-9]\d{0,5})_(0|[1-9]\d{0,5})_(0|[1-9]\d{0,5})$/

/** A tile's name in an address, `level_column_row`, read back into its numbers. Whether the picture has that tile is for its pyramid to say. */
export const TileAddressSchema = z
  .string()
  .regex(TILE_NAME)
  .transform((name): TileAddress => {
    const [level, column, row] = name.split('_').map(Number)
    return { level: level ?? 0, column: column ?? 0, row: row ?? 0 }
  })

/** The name a tile has in an address. */
export function tileName(tile: TileAddress): string {
  return `${tile.level}_${tile.column}_${tile.row}`
}

interface Size {
  width: number
  height: number
}

/** A rectangle of pixels, from its top left corner. */
export interface PyramidRegion {
  left: number
  top: number
  width: number
  height: number
}

/** One size of a picture: level k is the picture halved k times, rounding up. */
export interface PyramidLevel extends Size {
  columns: number
  rows: number
  /** Where its pixels start in a file that holds every level, one after another, row by row. */
  offset: number
}

/**
 * The sizes a picture is kept at (decision 27 of the browser preview to-do):
 * the picture itself, then halved, rounding up, until one tile holds it, as
 * libvips' tile pyramids are. The server and the browser both work tiles out
 * from this, so they always agree.
 */
export function pyramidLevels(size: Size): PyramidLevel[] {
  const levels: PyramidLevel[] = []
  let offset = 0
  for (let level = 0; ; level += 1) {
    const divisor = 2 ** level
    const width = Math.ceil(size.width / divisor)
    const height = Math.ceil(size.height / divisor)
    levels.push({
      width,
      height,
      columns: Math.ceil(width / TILE_SIZE),
      rows: Math.ceil(height / TILE_SIZE),
      offset,
    })
    offset += width * height * PYRAMID_CHANNELS
    if (width <= TILE_SIZE && height <= TILE_SIZE) return levels
  }
}

/** The tiles of a picture of this size, cut from its top left corner; a level past a pyramid's smallest is cut the same way. */
export function levelGrid(size: Size): PyramidLevel {
  return {
    width: size.width,
    height: size.height,
    columns: Math.ceil(size.width / TILE_SIZE),
    rows: Math.ceil(size.height / TILE_SIZE),
    offset: 0,
  }
}

/** The smallest level of a picture's pyramid: the whole picture in one tile, which is drawn under the tiles on screen while they are drawn (decision 27). */
export function overviewLevel(size: Size): number {
  return pyramidLevels(size).length - 1
}

/** The bytes of a file that holds every level. */
export function pyramidBytes(size: Size): number {
  let bytes = 0
  for (const level of pyramidLevels(size)) {
    bytes += level.width * level.height * PYRAMID_CHANNELS
  }
  return bytes
}

function isIndex(value: number, count: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < count
}

/** The part of a level one tile holds; the last column and row are cut to the level's edge. */
export function tileRegion(
  level: PyramidLevel,
  column: number,
  row: number,
): PyramidRegion {
  if (!isIndex(column, level.columns) || !isIndex(row, level.rows)) {
    throw new RangeError(
      `The level has no tile at column ${column}, row ${row}.`,
    )
  }
  const left = column * TILE_SIZE
  const top = row * TILE_SIZE
  return {
    left,
    top,
    width: Math.min(TILE_SIZE, level.width - left),
    height: Math.min(TILE_SIZE, level.height - top),
  }
}

/** The tiles of a level a region of it touches, row by row. */
export function tilesOver(
  level: PyramidLevel,
  region: PyramidRegion,
): Array<{ column: number; row: number }> {
  const first = {
    column: Math.max(0, Math.floor(region.left / TILE_SIZE)),
    row: Math.max(0, Math.floor(region.top / TILE_SIZE)),
  }
  const last = {
    column: Math.min(
      level.columns - 1,
      Math.ceil((region.left + region.width) / TILE_SIZE) - 1,
    ),
    row: Math.min(
      level.rows - 1,
      Math.ceil((region.top + region.height) / TILE_SIZE) - 1,
    ),
  }
  const tiles: Array<{ column: number; row: number }> = []
  for (let row = first.row; row <= last.row; row += 1) {
    for (let column = first.column; column <= last.column; column += 1) {
      tiles.push({ column, row })
    }
  }
  return tiles
}

/**
 * The level to draw from when the screen shows `density` of its pixels for
 * each pixel of the picture: the smallest one that still has at least as
 * many, so nothing is enlarged, and the picture itself from one screen pixel
 * a picture pixel up.
 */
export function levelForDensity(size: Size, density: number): number {
  const last = pyramidLevels(size).length - 1
  if (density >= 1) return 0
  const level = Math.floor(Math.log2(1 / density))
  return Math.min(last, Math.max(0, level))
}
