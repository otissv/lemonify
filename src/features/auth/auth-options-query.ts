import { queryOptions } from '@tanstack/react-query'

import { getAuthOptions } from '@/features/auth/me-client'

/** What signing in needs, which stays the same while the server runs. */
export const authOptionsQuery = queryOptions({
  queryKey: ['auth-options'],
  queryFn: () => getAuthOptions(),
  staleTime: 'static',
})
