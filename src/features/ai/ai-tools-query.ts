import { queryOptions } from '@tanstack/react-query'

import { listAiTools } from '@/features/ai/ai-functions'

/** The AI tools and their models, which stay the same while the server runs, so a tab reads them once. */
export const aiToolsQuery = queryOptions({
  queryKey: ['ai-tools'],
  queryFn: () => listAiTools(),
  staleTime: 'static',
  gcTime: Infinity,
})
