import { z } from 'zod'

import { editHistorySchema } from '@/features/pipeline/edit-history'
import { namedItemSchema } from '@/features/pipeline/named-item'
import { WorkflowDefinitionSchema } from '@/features/workflows/workflow'
import { WorkflowHistoryPatchSchema } from '@/features/workflows/workflow-change'

/** The orders of the list of workflows: the last changed first, the newest first, and by name. */
export const WORKFLOW_SORTS = ['changed', 'newest', 'name'] as const
export type WorkflowSort = (typeof WORKFLOW_SORTS)[number]

/** One row of the list of workflows. */
export const workflowSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Changes must name the revision they were made on, so two tabs never overwrite each other. */
  revision: z.number().int(),
  /** Rises when the name changes, which a rename must name. Edits do not raise it, so a rename and an edit never refuse each other. */
  detailsRevision: z.number().int(),
  updatedAt: z.string(),
})

export type WorkflowSummary = z.infer<typeof workflowSummarySchema>

/** The row the list shows for a workflow. */
export function workflowSummaryOf({
  id,
  name,
  revision,
  detailsRevision,
  updatedAt,
}: WorkflowSummary): WorkflowSummary {
  return { id, name, revision, detailsRevision, updatedAt }
}

/** A Workflow as the editor works with it. */
export const workflowViewSchema = WorkflowDefinitionSchema.extend({
  ...workflowSummarySchema.shape,
  /** The documents and workflows the layers use themselves, each once. */
  used: z.array(namedItemSchema).readonly(),
  canUndo: z.boolean(),
  canRedo: z.boolean(),
  /** The Edit history entries either side of the cursor, so the editor can show an undo or redo at once. */
  history: editHistorySchema(WorkflowHistoryPatchSchema),
  createdAt: z.string(),
})

export type WorkflowView = z.output<typeof workflowViewSchema>
