import type { TextureSize } from '@/features/render-engine/renderer'

/**
 * Grows an engine's canvas so a picture of `size` fits, and never shrinks
 * it, so presenting a picture no bigger than one presented before leaves it
 * as it is (decision 38 of the browser preview to-do). A resize makes the
 * drawing buffer again, which on some GPUs takes longer than a frame.
 */
export function fitPresentCanvas(
  canvas: OffscreenCanvas,
  size: TextureSize,
): void {
  if (canvas.width < size.width) canvas.width = size.width
  if (canvas.height < size.height) canvas.height = size.height
}

/**
 * The frame of a picture drawn on the canvas at its left edge, `top` pixels
 * down: that part alone, the picture's size. The canvas is read when this is
 * called, so the next picture can be drawn on it straight away.
 */
export function presentedPart(
  canvas: OffscreenCanvas,
  size: TextureSize,
  top: number,
): Promise<ImageBitmap> {
  return createImageBitmap(canvas, 0, top, size.width, size.height)
}
