import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useMemo } from 'react'

import { aiToolsQuery } from '@/features/ai/ai-tools-query'
import {
  loadDocumentList,
  openSavedDocumentList,
} from '@/features/documents/document-list-route'
import { DocumentPage } from '@/features/documents/document-page'
import { stepToolEntries } from '@/features/workflows/ai-tool-entries'

export const Route = createFileRoute('/documents/$id')({
  beforeLoad: ({ params, location, preload }) => {
    if (!preload) openSavedDocumentList(params.id, location.search)
  },
  loader: async ({ context: { queryClient }, location, preload }) => {
    if (preload) return
    await Promise.all([
      queryClient.ensureQueryData(aiToolsQuery),
      loadDocumentList(queryClient, location.search),
    ])
  },
  component: DocumentRoutePage,
})

function DocumentRoutePage(): React.JSX.Element {
  const { id } = Route.useParams()
  const { data: offers } = useSuspenseQuery(aiToolsQuery)
  const tools = useMemo(() => offers.map(({ tool }) => tool), [offers])
  const catalogues = useMemo(
    () =>
      stepToolEntries(offers).map(({ tool, catalogue }) => ({
        tool: tool.id,
        catalogue,
      })),
    [offers],
  )
  return <DocumentPage id={id} tools={tools} catalogues={catalogues} />
}
