import { z } from 'zod'

import { listQuerySchema } from '@/features/lists/list-query'
import {
  MAX_WORKFLOW_INPUTS,
  WorkflowNameSchema,
} from '@/features/workflows/workflow'
import { WorkflowChangeSchema } from '@/features/workflows/workflow-change'
import { WORKFLOW_SORTS } from '@/features/workflows/workflow-view'

const id = z.string().min(1)
const revision = z.number().int().nonnegative()

/** What the list of workflows takes. */
export const workflowListQuerySchema = listQuerySchema(WORKFLOW_SORTS)

/** A new workflow with nothing in it but its input layer. */
export const newWorkflowSchema = z.strictObject({
  /** `Workflow` and a number when left out. */
  name: WorkflowNameSchema.optional(),
})

export const freeNameQuerySchema = z.object({
  /** The name to make free, by a number after it when it is taken. */
  like: WorkflowNameSchema.optional(),
})

/** A new name. */
export const workflowDetailsSchema = z.strictObject({
  /** The `detailsRevision` the change was made on. */
  detailsRevision: revision,
  name: WorkflowNameSchema,
})

/** An undo or a redo, made on this revision. */
export const workflowStepSchema = z.strictObject({ revision })

/** One edit, made on this revision. */
export const workflowEditSchema = workflowStepSchema.extend({
  change: WorkflowChangeSchema,
})

/** A run over the chosen input images of the workflow, or all of them. */
export const newRunSchema = z.strictObject({
  sourceIds: z.array(id).max(MAX_WORKFLOW_INPUTS).optional(),
})

export const RUN_SORTS = ['newest', 'oldest'] as const

/** What the list of runs takes; the search is of their workflows' names. */
export const runListQuerySchema = listQuerySchema(RUN_SORTS).safeExtend({
  workflowId: id.optional(),
})
