import { z } from 'zod'

import {
  MAX_SEARCH_LENGTH,
  listQuerySchema,
  pageQuerySchema,
} from '@/features/lists/list-query'
import { CaptionTextSchema } from '@/features/sources/caption'

export const IMAGE_SORTS = ['newest', 'oldest', 'name', 'largest'] as const
export type ImageSort = (typeof IMAGE_SORTS)[number]

export function isDescending(sort: ImageSort): boolean {
  return sort === 'newest' || sort === 'largest'
}

/** The most images a request may name; more are chosen by a search or as the whole library. */
export const MAX_NAMED_IMAGES = 1000

const searchTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_SEARCH_LENGTH, `Search for 1 to ${MAX_SEARCH_LENGTH} characters.`)

/** What the list of library images takes. */
export const imageListQuerySchema = pageQuerySchema(IMAGE_SORTS)

/** What a search of them takes. */
export const imageSearchQuerySchema = listQuerySchema(IMAGE_SORTS).safeExtend({
  q: searchTextSchema,
  /** False finds by words alone, without waiting for the model that finds by meaning. */
  meaning: z.stringbool().default(true),
})
export type ImageSearchQuery = z.infer<typeof imageSearchQuerySchema>

const idsSchema = z.array(z.string().min(1)).max(MAX_NAMED_IMAGES)

export const MAX_LOOKED_UP_IMAGES = 100

/** Images looked up by id: the ids, with commas between them. */
export const imageLookupSchema = z.object({
  ids: z
    .string()
    .transform((ids) => ids.split(','))
    .pipe(z.array(z.string().min(1)).max(MAX_LOOKED_UP_IMAGES)),
})

/**
 * Images chosen for something: by name, or all of them (decision 21 of the API
 * design): every image `q` finds, or the whole library without one, but for
 * those taken out. The server works out which they are.
 */
export const imageSelectionSchema = z.union([
  z.strictObject({ ids: idsSchema.min(1, 'Choose at least one image.') }),
  z.strictObject({
    all: z.literal(true),
    q: searchTextSchema.optional(),
    /** The order they are taken in, where that matters. */
    sort: z.enum(IMAGE_SORTS).default(IMAGE_SORTS[0]),
    except: idsSchema.default([]),
    /** How many the person saw them to be, without those in `except`; the request is refused when they are not as many now. */
    count: z.number().int().nonnegative().optional(),
  }),
])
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
