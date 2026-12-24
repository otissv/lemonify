import {
  TILE_SIZE,
  TileAddressSchema,
  pyramidLevels,
} from '@/lib/images/tile-pyramid'
import type { PyramidInfo, TileAddress } from '@/lib/images/tile-pyramid'

import { NotFoundError } from '../errors.ts'
import { encodeTile, readOverview, readTile } from './pyramid-file.ts'
import type { RenderKind, RenderStore } from './render-store.ts'
import { SMALL_PICTURE_SIDE, smallPictureOf } from './small-picture.ts'
import type { SmallPicture } from './small-picture.ts'

export const TILE_MEDIA_TYPE = 'image/webp'

const NO_TILE = 'That tile does not exist.'

/** A tile named `level_column_row` in an address; a name that is not one is missing. */
export function tileAddressOf(name: string): TileAddress {
  const parsed = TileAddressSchema.safeParse(name)
  if (!parsed.success) throw new NotFoundError(NO_TILE)
  return parsed.data
}

/** A tile as the browser is sent it. */
export interface EncodedTile {
  data: Buffer
  mediaType: string
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

function hasTile(info: PyramidInfo, tile: TileAddress): boolean {
  const level = pyramidLevels(info)[tile.level]
  return (
    level !== undefined && tile.column < level.columns && tile.row < level.rows
  )
}

/**
 * Pictures the render cache keeps as tile pyramids (decision 27 of the
 * browser preview to-do), read for the browser: their size, and any tile,
 * encoded when it is asked for. A pyramid is only usable with the size of its
 * picture, so one stored without it counts as not stored and is made again.
 */
export class StoredPyramids {
  readonly #renders: RenderStore

  constructor(renders: RenderStore) {
    this.#renders = renders
  }

  /** The size of the stored picture and the side of its tiles; undefined when it is not stored. */
  async info(kind: RenderKind, key: string): Promise<PyramidInfo | undefined> {
    return (await this.#stored(kind, key))?.info
  }

  /**
   * One tile of the stored picture; undefined when it is not stored, even when
   * the cache lets it go while it is read. A tile the picture does not have is
   * missing.
   */
  async tile(
    kind: RenderKind,
    key: string,
    tile: TileAddress,
  ): Promise<EncodedTile | undefined> {
    const stored = await this.#stored(kind, key)
    if (stored === undefined) return undefined
    const { file, info } = stored
    if (!hasTile(info, tile)) throw new NotFoundError(NO_TILE)
    try {
      const pixels = await readTile(
        file,
        info,
        tile.level,
        tile.column,
        tile.row,
      )
      return { data: await encodeTile(pixels), mediaType: TILE_MEDIA_TYPE }
    } catch (error) {
      if (isMissing(error)) return undefined
      throw error
    }
  }

  /** The whole stored picture, made small enough to look at; undefined when it is not stored, even when the cache lets it go while it is read. */
  async overview(
    kind: RenderKind,
    key: string,
  ): Promise<SmallPicture | undefined> {
    const stored = await this.#stored(kind, key)
    if (stored === undefined) return undefined
    const { width, height } = stored.info
    const size = { width, height }
    try {
      const pixels = await readOverview(stored.file, size, SMALL_PICTURE_SIDE)
      return await smallPictureOf(pixels, size)
    } catch (error) {
      if (isMissing(error)) return undefined
      throw error
    }
  }

  async #stored(
    kind: RenderKind,
    key: string,
  ): Promise<{ file: string; info: PyramidInfo } | undefined> {
    const file = await this.#renders.find(kind, key)
    if (file === undefined) return undefined
    const size = await this.#renders.size(kind, key)
    if (size === undefined) return undefined
    return {
      file,
      info: { width: size.width, height: size.height, tileSize: TILE_SIZE },
    }
  }
}
