import type { QueryClient } from '@tanstack/react-query'

import {
  deleteRowOptions,
  renameRowOptions,
} from '@/features/lists/row-mutations'
import {
  deleteWorkflow,
  updateWorkflow,
} from '@/features/workflows/workflows-client'
import { workflowLists } from '@/features/workflows/workflows-queries'

const CHANGES = {
  lists: workflowLists,
  kind: 'workflow',
  rename: updateWorkflow,
  remove: deleteWorkflow,
} as const

export function renameWorkflowOptions(client: QueryClient) {
  return renameRowOptions(client, CHANGES)
}

export function deleteWorkflowOptions(client: QueryClient) {
  return deleteRowOptions(client, CHANGES)
}
