import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useMemo } from 'react'

import { aiToolsQuery } from '@/features/ai/ai-tools-query'
import { stepToolEntries } from '@/features/workflows/ai-tool-entries'
import {
  loadWorkflowList,
  openSavedWorkflowList,
} from '@/features/workflows/workflow-list-route'
import { WorkflowPage } from '@/features/workflows/workflow-page'

export const Route = createFileRoute('/workflows/$id')({
  beforeLoad: ({ params, location, preload }) => {
    if (!preload) openSavedWorkflowList(params.id, location.search)
  },
  loader: async ({ context: { queryClient }, location, preload }) => {
    if (preload) return
    await Promise.all([
      queryClient.ensureQueryData(aiToolsQuery),
      loadWorkflowList(queryClient, location.search),
    ])
  },
  component: WorkflowRoutePage,
})

function WorkflowRoutePage(): React.JSX.Element {
  const { id } = Route.useParams()
  const { data: offers } = useSuspenseQuery(aiToolsQuery)
  const aiTools = useMemo(() => stepToolEntries(offers), [offers])
  return <WorkflowPage key={id} id={id} aiTools={aiTools} />
}
