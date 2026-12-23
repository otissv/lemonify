import type { QueryClient } from '@tanstack/react-query'
import { redirect } from '@tanstack/react-router'

import { paramsInAddress, savedAddress } from '@/features/lists/list-params'
import type { Search } from '@/features/lists/list-params'
import { WORKFLOW_LIST } from '@/features/workflows/workflow-list-options'
import { workflowListQuery } from '@/features/workflows/workflows-queries'

/** For the `beforeLoad` of a page with the list of workflows, as `openSavedDocumentList` is for documents. */
export function openSavedWorkflowList(id: string, search: Search): void {
  const saved = savedAddress(search, WORKFLOW_LIST)
  if (saved === undefined) return
  throw redirect({
    to: '/workflows/$id',
    params: { id },
    search: saved as never,
    replace: true,
  })
}

/** For the `loader` of such a page: the list as the address asks for it. */
export function loadWorkflowList(
  client: QueryClient,
  search: Search,
): Promise<void> {
  const { select: _select, ...asked } = paramsInAddress(search, WORKFLOW_LIST)
  return client.prefetchQuery(workflowListQuery(asked))
}
