import { queryOptions } from '@tanstack/react-query'

import { RowLists } from '@/features/lists/row-lists'
import { workflowListQuerySchema } from '@/features/workflows/workflow-requests'
import type { WorkflowSummary } from '@/features/workflows/workflow-view'
import { listWorkflows } from '@/features/workflows/workflows-client'
import type { WorkflowListQuery } from '@/features/workflows/workflows-client'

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
