import { z } from 'zod'

import { listQuerySchema, pageQuerySchema } from '@/features/lists/list-query'
import { searchTextSchema, selectionSchema } from '@/features/lists/selection'
import { CaptionTextSchema } from '@/features/sources/caption'

export const IMAGE_SORTS = ['newest', 'oldest', 'name', 'largest'] as const
export type ImageSort = (typeof IMAGE_SORTS)[number]

export function isDescending(sort: ImageSort): boolean {
  return sort === 'newest' || sort === 'largest'
}

/** What the list of library images takes. */
export const imageListQuerySchema = pageQuerySchema(IMAGE_SORTS)

/** What a search of them takes. */
export const imageSearchQuerySchema = listQuerySchema(IMAGE_SORTS).safeExtend({
  q: searchTextSchema,
  /** False finds by words alone, without waiting for the model that finds by meaning. */
  meaning: z.stringbool().default(true),
})
export type ImageSearchQuery = z.infer<typeof imageSearchQuerySchema>

/** Images chosen for something. */
export const imageSelectionSchema = selectionSchema(
  IMAGE_SORTS,
  'Choose at least one image.',
)
export type ImageSelection = z.input<typeof imageSelectionSchema>

/** A new document for each of the images. */
export const documentsFromImagesSchema = z.strictObject({
  images: imageSelectionSchema,
})

/** Images to add to a workflow's input images, on this revision of it. */
export const addImagesSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  images: imageSelectionSchema,
})

/** A run over the chosen input images of a workflow, or all of them. */
export const newRunSchema = z.strictObject({
  images: imageSelectionSchema.optional(),
})

/** A person's own caption of an image, and the revision it was written on. */
export const captionChangeSchema = z.object({
  revision: z.iso.datetime({ offset: true }).nullable(),
  text: CaptionTextSchema,
})
export type CaptionChange = z.infer<typeof captionChangeSchema>
