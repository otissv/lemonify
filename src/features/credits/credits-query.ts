import { queryOptions } from '@tanstack/react-query'

import { appApi } from '@/features/api/app-api'

/** What the licences require credit for, which stays the same while the server runs. */
export const creditsQuery = queryOptions({
  queryKey: ['credits'],
  queryFn: ({ signal }) => appApi.credits.list(undefined, { signal }),
  staleTime: 'static',
})
