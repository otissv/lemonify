import { z } from 'zod'

/** A work whose licence requires credit: a model, or where a standard LUT is from. */
export const creditedModelSchema = z.object({
  name: z.string(),
  description: z.string(),
  author: z.string(),
  licence: z.string(),
  licenceUrl: z.string(),
  source: z.string(),
  /** What was changed from the work as published; absent when it is used as published. */
  changes: z.string().optional(),
})

export type CreditedModel = z.infer<typeof creditedModelSchema>
