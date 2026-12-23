import { queryOptions } from '@tanstack/react-query'

import { apiReference } from '@/features/api-docs/api-reference'
import { appApi } from '@/features/api/app-api'

/** The API's endpoints as the page shows them, which stay the same while the server runs. */
export const apiReferenceQuery = queryOptions({
  queryKey: ['api-reference'],
  queryFn: async ({ signal }) =>
    apiReference(await appApi.apiDocument.get(undefined, { signal })),
  staleTime: 'static',
})
