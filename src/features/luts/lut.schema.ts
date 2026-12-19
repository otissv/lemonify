import { z } from 'zod'

import { LutCategorySchema } from '@/features/luts/standard-lut'

/** The part of a library LUT the browser needs; its values are fetched by id. */
export const LutSummarySchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  /** A standard LUT's group; null for one of the User's own. */
  category: LutCategorySchema.nullable(),
  dimension: z.union([z.literal(1), z.literal(3)]),
  size: z.number().int().positive(),
  bytes: z.number().int().positive(),
  createdAt: z.string(),
})

export type LutSummary = z.infer<typeof LutSummarySchema>
