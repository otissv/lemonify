import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import {
  getTextScript,
  saveTextScript,
} from '@/features/sources/text-script-client'

export const textScriptQuery = queryOptions({
  queryKey: ['text-script'] as const,
  queryFn: ({ signal }) => getTextScript(signal),
})

const { queryKey } = textScriptQuery

/** Chooses another script. When it is refused the server's is read again, since it may have been chosen elsewhere. */
export function saveTextScriptOptions(client: QueryClient) {
  return mutationOptions({
    mutationFn: async (script: string) => {
      const { updatedAt } = await client.ensureQueryData(textScriptQuery)
      return saveTextScript({ revision: updatedAt, script })
    },
    onSuccess: (saved) => {
      client.setQueryData(queryKey, saved)
    },
    onError: () => client.invalidateQueries({ queryKey }),
  })
}
