import { queryOptions } from '@tanstack/react-query'

import { RowLists } from '@/features/lists/row-lists'
import { workflowListQuerySchema } from '@/features/workflows/workflow-requests'
import type { WorkflowSummary } from '@/features/workflows/workflow-view'
import {
  freeWorkflowName,
  getWorkflow,
  listWorkflows,
} from '@/features/workflows/workflows-client'
import type { WorkflowListQuery } from '@/features/workflows/workflows-client'

/** What a change is about to be made from has to be as the server has it now, so it is asked for each time. */
const AS_IT_IS_NOW = { staleTime: 0, gcTime: 0 } as const

/** The lists of workflows this tab holds. */
export const workflowLists = new RowLists<WorkflowSummary, WorkflowListQuery>({
  name: 'workflows',
  searched: ({ name }) => [name],
})

/** One page of the workflows, as asked for; what is left out is what the API takes it to be. */
export function workflowListQuery(asked: Partial<WorkflowListQuery>) {
  const query: WorkflowListQuery = workflowListQuerySchema.parse(asked)
  return queryOptions({
    queryKey: [...workflowLists.key, query] as const,
    queryFn: ({ signal }) => listWorkflows(query, signal),
  })
}

/** A workflow to make something from or add to; the one being edited is in the editor store. */
export function workflowQuery(id: string) {
  return queryOptions({
    ...AS_IT_IS_NOW,
    queryKey: ['workflow', id] as const,
    queryFn: () => getWorkflow(id),
  })
}

/** A name no workflow has, like the one given, or `Workflow` and a number. */
export function freeWorkflowNameQuery(like?: string) {
  return queryOptions({
    ...AS_IT_IS_NOW,
    queryKey: ['free-workflow-name', like] as const,
    queryFn: () => freeWorkflowName(like),
  })
}
