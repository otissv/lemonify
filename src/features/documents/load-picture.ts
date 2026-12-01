import { pictureSizeFromHeaders } from '@/features/documents/picture-size-headers'
import type { PictureSize } from '@/features/pipeline/canvas'

/** A picture the browser could not fetch or decode. */
export class PictureLoadError extends Error {
  constructor(url: string, reason: string) {
    super(`The picture at ${url} could not be loaded: ${reason}.`)
    this.name = 'PictureLoadError'
  }
}

export interface LoadedPicture {
  bitmap: ImageBitmap
  /** The size of what it is a picture of, in its own pixels: from the response when it is a smaller copy, else its own. */
  size: PictureSize
}

/**
 * Fetches a picture the browser engine draws from, an AI result's preview
 * copy or the server's picture, and decodes it as the engines read pictures:
 * alpha not premultiplied and colours as stored (decision 4 of the browser
 * preview to-do). The caller owns the bitmap and closes it.
 */
export async function loadPicture(
  url: string,
  signal: AbortSignal,
): Promise<LoadedPicture> {
  const response = await fetch(url, { signal, credentials: 'same-origin' })
  if (!response.ok) throw new PictureLoadError(url, `HTTP ${response.status}`)
  const bitmap = await createImageBitmap(await response.blob(), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  })
  const size = pictureSizeFromHeaders(response.headers) ?? {
    width: bitmap.width,
    height: bitmap.height,
  }
  return { bitmap, size }
}
