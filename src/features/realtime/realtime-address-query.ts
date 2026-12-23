import { queryOptions } from '@tanstack/react-query'

import { appApi } from '@/features/api/app-api'

/** Where this tab opens its live connection, which stays the same while the server runs. */
export const realtimeAddressQuery = queryOptions({
  queryKey: ['realtime-address'],
  queryFn: () => appApi.realtime.address(),
  staleTime: 'static',
})
