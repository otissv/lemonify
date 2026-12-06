import { z } from 'zod'

/**
 * What a pixel layer is painted with: its newest stroke, which names the
 * one before it, and so on back to its first. The strokes themselves are
 * stored beside the document (decision 15 of the painting to-do), so the
 * pipeline and each Edit history entry only say which stroke is the newest.
 */
export const PaintingSchema = z.strictObject({
  head: z.uuid(),
  /** How many strokes lead to `head`, the first included. */
  count: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  /** The library images its strokes read: those of the masks applied to the layer (masks decision 15), kept as the document's own and from deletion while the painting holds them. */
  sources: z.array(z.uuid()).min(1).optional(),
})

export type Painting = z.output<typeof PaintingSchema>

/** Decision 5 of the painting to-do. */
export const ONLY_PIXEL_LAYERS_PAINT = 'Painting is on the pixel layers only.'

/** Said when a layer's painting names strokes that are no longer stored. */
export const PAINTING_GONE = 'That painting is no longer available.'
