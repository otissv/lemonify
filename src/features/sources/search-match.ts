import { z } from 'zod'

import { sourceSummarySchema } from '@/features/documents/document'
import { pageSchema } from '@/features/lists/list-query'

/** How a library search found a picture (AI tools decision 81). */
export enum MatchedBy {
  /** Its file name holds every word of the search. */
  Name = 'name',
  /** Its caption holds every word of the search (AI tools decision 90). */
  Caption = 'caption',
  /** The text read in it holds every word of the search (AI tools decision 96). */
  Text = 'text',
  /** Its picture is close in meaning to the search, or to the picture "More like this" started from. */
  Meaning = 'meaning',
}

/** A picture a search found, how, and for a meaning match its score: 1 at best. */
export const imageMatchSchema = z.object({
  image: sourceSummarySchema,
  by: z.enum(MatchedBy),
  score: z.number().nullable(),
})
export type ImageMatch = z.infer<typeof imageMatchSchema>

/** A page of the library, with how many images it has in all. */
export const imagePageSchema = pageSchema(sourceSummarySchema).extend({
  total: z.number(),
})
export type ImagePage = z.infer<typeof imagePageSchema>

/** What a search found (AI tools decisions 81 and 82): name matches first, then caption matches, then read text matches, each in the order asked for, then meaning matches, closest first. */
export const imageSearchPageSchema = pageSchema(imageMatchSchema).extend({
  total: z.number(),
  /** How many pictures cannot be found by meaning yet. */
  waiting: z.number(),
  /** Why meaning matches are missing, or null. */
  notice: z.string().nullable(),
})
export type ImageSearchPage = z.infer<typeof imageSearchPageSchema>

/** The pictures most like one, closest first (AI tools decision 83). */
export const similarImagesSchema = imageSearchPageSchema.pick({
  items: true,
  waiting: true,
})
export type SimilarImages = z.infer<typeof similarImagesSchema>

export const searchWaitingSchema = imageSearchPageSchema.pick({ waiting: true })
export type SearchWaiting = z.infer<typeof searchWaitingSchema>
