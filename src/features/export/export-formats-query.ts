import { queryOptions } from '@tanstack/react-query'

import { appApi } from '@/features/api/app-api'

/** The formats the server can write, in the order the picker shows them, which stay the same while it runs. */
export const exportFormatsQuery = queryOptions({
  queryKey: ['export-formats'],
  queryFn: () => appApi.exportFormats.list(),
  staleTime: 'static',
  gcTime: Infinity,
})
