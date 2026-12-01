import { z } from 'zod'

/**
 * What an image layer is painted with: its newest stroke, which names the
 * one before it, and so on back to its first. The strokes themselves are
 * stored beside the document (decision 15 of the painting to-do), so the
 * pipeline and each Edit history entry only say which stroke is the newest.
 */
export const PaintingSchema = z.strictObject({
  head: z.uuid(),
  /** How many strokes lead to `head`, the first included. */
  count: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
})

export type Painting = z.output<typeof PaintingSchema>

/** Decision 5 of the painting to-do. */
export const ONLY_IMAGE_LAYERS_PAINT = 'Painting is on the image layers only.'

/** Said when a layer's painting names strokes that are no longer stored. */
export const PAINTING_GONE = 'That painting is no longer available.'
