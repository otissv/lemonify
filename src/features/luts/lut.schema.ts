import { z } from 'zod'

import { pageSchema } from '@/features/lists/list-query'

/** The part of a library LUT the browser needs; its values are fetched by id. */
export const LutSummarySchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  /** A standard LUT's group and the group within it; null for one of the User's own. */
  category: z.string().nullable(),
  subcategory: z.string().nullable(),
  /** What a standard LUT does to colour. */
  description: z.string().nullable(),
  dimension: z.union([z.literal(1), z.literal(3)]),
  size: z.number().int().positive(),
  bytes: z.number().int().positive(),
  createdAt: z.string(),
})

export type LutSummary = z.infer<typeof LutSummarySchema>

/** The LUT an import gives back. */
export const importedLutSchema = LutSummarySchema.extend({
  /** False when the library had a LUT with this name and these colours already, which is the one given (LUT lab decision 10). */
  added: z.boolean(),
})
export type ImportedLut = z.infer<typeof importedLutSchema>

/** A page of LUTs, with how many there are in all. */
export const lutPageSchema = pageSchema(LutSummarySchema).extend({
  total: z.number(),
})
export type LutPage = z.infer<typeof lutPageSchema>
