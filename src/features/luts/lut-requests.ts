import { z } from 'zod'

import { listQuerySchema } from '@/features/lists/list-query'
import { selectionSchema } from '@/features/lists/selection'
import { LutFormatSchema } from '@/features/luts/lut-export'

export const LUT_SORTS = ['newest', 'oldest', 'name'] as const
export type LutSort = (typeof LUT_SORTS)[number]

/** The standard LUTs were all added at once, so only their names order them. */
export const STANDARD_LUT_SORTS = ['name', 'name_descending'] as const
export type StandardLutSort = (typeof STANDARD_LUT_SORTS)[number]

/** What the list of a person's own LUTs takes. */
export const lutListQuerySchema = listQuerySchema(LUT_SORTS)
export type LutListQuery = z.output<typeof lutListQuerySchema>

/** What the list of standard LUTs takes: all of them, or one category or subcategory. */
export const standardLutListQuerySchema = listQuerySchema(
  STANDARD_LUT_SORTS,
).safeExtend({
  category: z.string().min(1).optional(),
  subcategory: z.string().min(1).optional(),
})
export type StandardLutListQuery = z.output<typeof standardLutListQuerySchema>

/** A person's own LUTs chosen for something. */
export const lutSelectionSchema = selectionSchema(
  LUT_SORTS,
  'Choose at least one LUT.',
)
export type LutSelection = z.input<typeof lutSelectionSchema>

export const lutFileQuerySchema = z.object({
  /** Left out for the LUT as Lemonify keeps it, which its drawing engines read. */
  format: LutFormatSchema.optional(),
})
