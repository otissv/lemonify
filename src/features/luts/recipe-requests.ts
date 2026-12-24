import { z } from 'zod'

import { RecipeChangeSchema } from '@/features/luts/recipe-change'

/** An undo or a redo of a recipe, made on this revision. */
export const recipeStepSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
})

/** One edit of a recipe, made on this revision. */
export const recipeEditSchema = recipeStepSchema.extend({
  change: RecipeChangeSchema,
})
