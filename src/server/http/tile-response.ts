import { Readable } from 'node:stream'

import { TileAddressSchema } from '@/lib/images/tile-pyramid'
import type { PyramidInfo, TileAddress } from '@/lib/images/tile-pyramid'

import { NotFoundError } from '../errors.ts'
import type { EncodedTile } from '../tools/stored-pyramids.ts'
import { streamResponse } from './stream-response.ts'

const NO_TILE = 'That tile does not exist.'
const A_YEAR_SECONDS = 31_536_000

/** A tile named `level_column_row` in an address; a name that is not one is missing. */
export function tileAddressOf(name: string): TileAddress {
  const parsed = TileAddressSchema.safeParse(name)
  if (!parsed.success) throw new NotFoundError(NO_TILE)
  return parsed.data
}

/** The size of a picture kept as tiles. An address of one always names the same picture, so the browser keeps the answer. */
export function pyramidInfoResponse(info: PyramidInfo): Response {
  return Response.json(info, {
    headers: {
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': `private, max-age=${A_YEAR_SECONDS}, immutable`,
    },
  })
}

/** One tile, which never changes either. */
export function tileResponse(tile: EncodedTile): Response {
  return streamResponse({
    stream: Readable.from([tile.data]),
    mediaType: tile.mediaType,
    bytes: tile.data.length,
    immutable: true,
  })
}
