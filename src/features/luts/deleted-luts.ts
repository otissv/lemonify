import { z } from 'zod'

import { MAX_REFUSALS_SHOWN } from '@/features/lists/selection'

export enum LutRefusedBecause {
  Missing = 'not_found',
  InUse = 'lut_in_use',
  Standard = 'standard_lut',
}

/** A LUT a delete left, and why: something uses it, it ships with Lemonify, or it is not the person's (or does not exist). */
export const refusedLutSchema = z.object({
  id: z.string(),
  /** Null when there is no such LUT. */
  name: z.string().nullable(),
  because: z.enum(LutRefusedBecause),
  reason: z.string(),
})
export type RefusedLut = z.infer<typeof refusedLutSchema>

/** What a delete of several LUTs did. */
export const deletedLutsSchema = z.object({
  /** How many were deleted. */
  deleted: z.number(),
  /** How many were not. */
  refused: z.number(),
  /** The first of those, each with the reason. */
  refusals: z.array(refusedLutSchema).max(MAX_REFUSALS_SHOWN),
})
export type DeletedLuts = z.infer<typeof deletedLutsSchema>
