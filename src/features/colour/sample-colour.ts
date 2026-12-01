import type { Rgba } from '@/features/colour/colour-value'

const OPAQUE_ENOUGH = 0

/** A point of a picture, as a share of its width and height. */
export interface Share {
  x: number
  y: number
}

/** The pixel of a picture of this size under a point given as a share of it, kept inside the picture. */
export function pixelAt(
  share: Share,
  size: { width: number; height: number },
): Share {
  return {
    x: Math.min(size.width - 1, Math.max(0, Math.floor(share.x * size.width))),
    y: Math.min(
      size.height - 1,
      Math.max(0, Math.floor(share.y * size.height)),
    ),
  }
}

/**
 * The colour shown at a point of the picture at `url`, opaque (decision 18
 * of the painting to-do: the eyedropper samples the canvas as shown), or
 * undefined where the picture is transparent or cannot be read.
 */
export async function sampleColour(
  url: string,
  share: Share,
): Promise<Rgba | undefined> {
  const image = new Image()
  image.src = url
  await image.decode()
  const at = pixelAt(share, {
    width: image.naturalWidth,
    height: image.naturalHeight,
  })
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (context === null) return undefined
  context.drawImage(image, at.x, at.y, 1, 1, 0, 0, 1, 1)
  const [r = 0, g = 0, b = 0, alpha = 0] = context.getImageData(0, 0, 1, 1).data
  if (alpha <= OPAQUE_ENOUGH) return undefined
  return { r, g, b, alpha: 1 }
}
