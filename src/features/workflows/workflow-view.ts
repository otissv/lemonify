import { z } from 'zod'

import { editHistorySchema } from '@/features/pipeline/edit-history'
import { namedItemSchema } from '@/features/pipeline/named-item'
import { WorkflowDefinitionSchema } from '@/features/workflows/workflow'
import { WorkflowHistoryPatchSchema } from '@/features/workflows/workflow-change'

/** A Workflow as the editor works with it. */
export const workflowViewSchema = WorkflowDefinitionSchema.extend({
  id: z.string(),
  name: z.string(),
  /** The documents and workflows the layers use themselves, each once. */
  used: z.array(namedItemSchema).readonly(),
  revision: z.number().int(),
  canUndo: z.boolean(),
  canRedo: z.boolean(),
  /** The Edit history entries either side of the cursor, so the editor can show an undo or redo at once. */
  history: editHistorySchema(WorkflowHistoryPatchSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type WorkflowView = z.output<typeof workflowViewSchema>
