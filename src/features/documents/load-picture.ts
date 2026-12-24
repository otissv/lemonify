import { pictureTileUrl } from '@/features/documents/image-urls'
import type { PictureSize } from '@/features/pipeline/canvas'
import { PyramidInfoSchema } from '@/lib/images/tile-pyramid'
import type { TileAddress } from '@/lib/images/tile-pyramid'

/** A picture the browser could not fetch or decode. */
export class PictureLoadError extends Error {
  constructor(
    url: string,
    reason: string,
    /** What the server answered with, when it refused. */
    readonly status?: number,
  ) {
    super(`The picture at ${url} could not be loaded: ${reason}.`)
    this.name = 'PictureLoadError'
  }
}

async function fetched(url: string, signal: AbortSignal): Promise<Response> {
  const response = await fetch(url, { signal, credentials: 'same-origin' })
  if (!response.ok) {
    const { status } = response
    throw new PictureLoadError(url, `HTTP ${status}`, status)
  }
  return response
}

/** The size of a picture the browser engine draws from, kept as tiles: a preview copy or the server's picture (decisions 4 and 27 of the browser preview to-do). */
export async function loadPictureInfo(
  picture: string,
  signal: AbortSignal,
): Promise<PictureSize> {
  const response = await fetched(picture, signal)
  const info = PyramidInfoSchema.safeParse(await response.json())
  if (!info.success) {
    throw new PictureLoadError(
      picture,
      'the answer is not the size of a picture',
    )
  }
  return { width: info.data.width, height: info.data.height }
}

/** One tile of such a picture, decoded as the engines read pictures: alpha not premultiplied and colours as stored. The caller owns the bitmap and closes it. */
export async function loadTile(
  picture: string,
  tile: TileAddress,
  signal: AbortSignal,
): Promise<ImageBitmap> {
  const response = await fetched(pictureTileUrl(picture, tile), signal)
  return createImageBitmap(await response.blob(), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  })
}
