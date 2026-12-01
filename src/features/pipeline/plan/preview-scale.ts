import type { Canvas } from '@/features/pipeline/canvas'

/** The longest side of a preview; images are shown no larger, whatever their real size. */
export const PREVIEW_MAX_SIZE = 2560

/**
 * How much smaller than its full size the browser draws a document's picture
 * (decision 14 of the browser preview to-do): the canvas fitted inside the
 * preview size, never enlarged. Every pixel option is multiplied by it.
 */
export function previewScale(canvas: Pick<Canvas, 'width' | 'height'>): number {
  return Math.min(1, PREVIEW_MAX_SIZE / Math.max(canvas.width, canvas.height))
}
