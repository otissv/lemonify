import { layerToCanvas } from '@/features/painting/layer-space'
import type { LayerFrame } from '@/features/painting/layer-space'
import type { Box } from '@/features/painting/stroke-geometry'
import type { Size } from '@/features/pipeline/layer-geometry'

/** The most pixels across a picture laid over the canvas is drawn at. */
export const PLACED_SIDE = 2048

/** Where a picture worked out in a layer's coordinates lies: its box there, at `scale`. */
export interface PicturePlace {
  box: Box
  scale: number
}

/** The backing size of a canvas element laid over the canvas: the canvas, made smaller to at most `PLACED_SIDE` across. */
export function placedBacking(canvas: Size): Size {
  const shrink = Math.min(
    1,
    PLACED_SIDE / Math.max(canvas.width, canvas.height),
  )
  return {
    width: Math.max(1, Math.round(canvas.width * shrink)),
    height: Math.max(1, Math.round(canvas.height * shrink)),
  }
}

/** RGBA pixels as a picture to draw; undefined where the browser gives no 2D context. */
export function pixelsPicture(
  data: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
): HTMLCanvasElement | undefined {
  const picture = document.createElement('canvas')
  picture.width = width
  picture.height = height
  const context = picture.getContext('2d')
  if (context === null) return undefined
  context.putImageData(new ImageData(data, width, height), 0, 0)
  return picture
}

/** Clears `element` and fills it with `colour`, or leaves it clear without one. */
export function clearPlaced(element: HTMLCanvasElement, colour?: string): void {
  const context = element.getContext('2d')
  if (context === null) return
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, element.width, element.height)
  if (colour === undefined) return
  context.fillStyle = colour
  context.fillRect(0, 0, element.width, element.height)
}

/** Draws a picture worked out in the layer's coordinates where the layer sits on the canvas, turned and scaled with it, over what `element` holds. */
export function drawPlaced(
  element: HTMLCanvasElement,
  picture: CanvasImageSource,
  place: PicturePlace,
  frame: LayerFrame,
  canvas: Size,
): void {
  const context = element.getContext('2d')
  if (context === null) return
  const origin = layerToCanvas({ x: 0, y: 0 }, frame)
  const across = layerToCanvas({ x: 1, y: 0 }, frame)
  const down = layerToCanvas({ x: 0, y: 1 }, frame)
  const ax = (across.x - origin.x) / place.scale
  const ay = (across.y - origin.y) / place.scale
  const dx = (down.x - origin.x) / place.scale
  const dy = (down.y - origin.y) / place.scale
  const { left, top } = place.box
  const fit = element.width / canvas.width
  context.setTransform(
    ax * fit,
    ay * fit,
    dx * fit,
    dy * fit,
    (origin.x + ax * left + dx * top) * fit,
    (origin.y + ay * left + dy * top) * fit,
  )
  context.imageSmoothingEnabled = false
  context.drawImage(picture, 0, 0)
  context.setTransform(1, 0, 0, 1, 0, 0)
}
