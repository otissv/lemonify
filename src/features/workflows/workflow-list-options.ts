import type { ListOptions } from '@/features/lists/list-params'
import { WORKFLOW_SORTS } from '@/features/workflows/workflow-view'
import type { WorkflowSort } from '@/features/workflows/workflow-view'

/** The sidebar's list of workflows, which every page keeps in its address. */
export const WORKFLOW_LIST: ListOptions<typeof WORKFLOW_SORTS> = {
  list: 'workflows',
  prefix: 'workflows',
  sorts: WORKFLOW_SORTS,
}

export const WORKFLOW_SORT_NAMES: Readonly<Record<WorkflowSort, string>> = {
  changed: 'Last changed',
  newest: 'Newest first',
  name: 'Name',
}
