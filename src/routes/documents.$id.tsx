import { createFileRoute } from '@tanstack/react-router'

import type { AiCatalogues } from '@/features/ai/ai-defaults'
import { listAiTools } from '@/features/ai/ai-functions'
import { loadAiToolEntries } from '@/features/workflows/ai-tool-entries'
import { DocumentPage } from '@/features/documents/document-page'

export const Route = createFileRoute('/documents/$id')({
  loader: async () => {
    const [tools, entries] = await Promise.all([
      listAiTools(),
      loadAiToolEntries(),
    ])
    const catalogues: AiCatalogues = entries.map((entry) => ({
      tool: entry.tool.id,
      catalogue: entry.catalogue,
    }))
    return { tools, catalogues }
  },
  staleTime: Infinity,
  component: DocumentRoutePage,
})

function DocumentRoutePage(): React.JSX.Element {
  const { id } = Route.useParams()
  const { tools, catalogues } = Route.useLoaderData()
  return <DocumentPage id={id} tools={tools} catalogues={catalogues} />
}
