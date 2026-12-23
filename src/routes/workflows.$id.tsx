import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useMemo } from 'react'

import { aiToolsQuery } from '@/features/ai/ai-tools-query'
import { stepToolEntries } from '@/features/workflows/ai-tool-entries'
import { WorkflowPage } from '@/features/workflows/workflow-page'

export const Route = createFileRoute('/workflows/$id')({
  loader: async ({ context: { queryClient }, preload }) => {
    if (preload) return
    await queryClient.ensureQueryData(aiToolsQuery)
  },
  component: WorkflowRoutePage,
})

function WorkflowRoutePage(): React.JSX.Element {
  const { id } = Route.useParams()
  const { data: offers } = useSuspenseQuery(aiToolsQuery)
  const aiTools = useMemo(() => stepToolEntries(offers), [offers])
  return <WorkflowPage key={id} id={id} aiTools={aiTools} />
}
