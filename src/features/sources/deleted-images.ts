import { z } from 'zod'

/** The most refusals a delete describes; it counts all of them. */
export const MAX_REFUSALS_SHOWN = 100

export enum RefusedBecause {
  Missing = 'not_found',
  InUse = 'image_in_use',
}

/** An image a delete left, and why: something uses it, or it is not the person's (or does not exist). */
export const refusedImageSchema = z.object({
  id: z.string(),
  /** Null when there is no such image. */
  fileName: z.string().nullable(),
  because: z.enum(RefusedBecause),
  reason: z.string(),
})
export type RefusedImage = z.infer<typeof refusedImageSchema>

/** What a delete of several images did. */
export const deletedImagesSchema = z.object({
  /** How many were deleted. */
  deleted: z.number(),
  /** How many were not. */
  refused: z.number(),
  /** The first of those, each with the reason. */
  refusals: z.array(refusedImageSchema).max(MAX_REFUSALS_SHOWN),
})
export type DeletedImages = z.infer<typeof deletedImagesSchema>
