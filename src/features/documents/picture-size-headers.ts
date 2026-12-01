import type { PictureSize } from '@/features/pipeline/canvas'

/** The width, in its own pixels, of the picture a served image shows, when the image is a smaller copy of it. */
export const PICTURE_WIDTH_HEADER = 'X-Picture-Width'
/** The height to go with `PICTURE_WIDTH_HEADER`. */
export const PICTURE_HEIGHT_HEADER = 'X-Picture-Height'

const WHOLE_NUMBER = /^[1-9][0-9]*$/

function side(value: string | null): number | undefined {
  if (value === null || !WHOLE_NUMBER.test(value)) return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : undefined
}

/** The size the headers give, or undefined when they give none or a size that is not one. */
export function pictureSizeFromHeaders(
  headers: Headers,
): PictureSize | undefined {
  const width = side(headers.get(PICTURE_WIDTH_HEADER))
  const height = side(headers.get(PICTURE_HEIGHT_HEADER))
  if (width === undefined || height === undefined) return undefined
  return { width, height }
}
