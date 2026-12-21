import type { Rgba } from '@/features/colour/colour-value'

/** A point of a picture, as a share of its width and height, so it means the same place at any size. */
export interface Share {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

/** A pixel's red, green, blue and alpha, each 0 to 255. */
export type PixelChannels = readonly [number, number, number, number]

/** At or below this alpha a pixel shows nothing to take a colour from. */
const TRANSPARENT = 0

/**
 * The colour a pixel shows, as the eyedropper and `document sample` take it
 * (painting to-do decision 18, agent painting decision 5): opaque, since a
 * colour picked is painted at the tool's own opacity, or undefined where the
 * picture is transparent.
 */
export function shownColour([r, g, b, alpha]: PixelChannels): Rgba | undefined {
  if (alpha <= TRANSPARENT) return undefined
  return { r, g, b, alpha: 1 }
}

/** The pixel of a picture of this size under a point given as a share of it, kept inside the picture. */
export function pixelAt(share: Share, size: Size): Share {
  return {
    x: Math.min(size.width - 1, Math.max(0, Math.floor(share.x * size.width))),
    y: Math.min(
      size.height - 1,
      Math.max(0, Math.floor(share.y * size.height)),
    ),
  }
}

/** Why a point in canvas pixels is not on the canvas, or undefined when it is: from the top left corner up to, not on, the far edges. */
export function canvasPointProblem(
  at: Share,
  canvas: Size,
): string | undefined {
  const inside =
    at.x >= 0 && at.y >= 0 && at.x < canvas.width && at.y < canvas.height
  if (inside) return undefined
  return `The point ${at.x},${at.y} is outside the canvas, which is ${canvas.width} × ${canvas.height} pixels: x goes from 0 up to ${canvas.width} and y from 0 up to ${canvas.height}.`
}

/** A point in canvas pixels as a share of the canvas, which finds the same place in the picture shown at whatever size it is drawn. */
export function canvasShare(at: Share, canvas: Size): Share {
  return { x: at.x / canvas.width, y: at.y / canvas.height }
}
