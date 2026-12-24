import { z } from 'zod'

import { HistoryPatchSchema } from '@/features/pipeline/document-change'
import { editHistorySchema } from '@/features/pipeline/edit-history'
import { PipelineStepSchema } from '@/features/pipeline/pipeline'

/** The recipe of a LUT as the editor works with it: the person's own list of colour steps, which the LUT does not follow until it is saved. */
export const recipeViewSchema = z.object({
  /** The id and name of the LUT it belongs to. */
  id: z.string(),
  name: z.string(),
  steps: z.array(PipelineStepSchema),
  /** Changes must name the revision they were made on, so two tabs never overwrite each other. */
  revision: z.number().int(),
  canUndo: z.boolean(),
  canRedo: z.boolean(),
  /** The Edit history entries either side of the cursor, so the editor can show an undo or redo at once. */
  history: editHistorySchema(HistoryPatchSchema),
  updatedAt: z.string(),
})

export type RecipeView = z.output<typeof recipeViewSchema>
