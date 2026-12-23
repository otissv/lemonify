import { queryOptions } from '@tanstack/react-query'

import { appApi } from '@/features/api/app-api'

/** The AI tools and their models, which stay the same while the server runs, so a tab reads them once. */
export const aiToolsQuery = queryOptions({
  queryKey: ['ai-tools'],
  queryFn: () => appApi.aiTools.list(),
  staleTime: 'static',
  gcTime: Infinity,
})
