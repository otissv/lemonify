import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import type { NewApiKey } from '@/features/api-keys/api-key'
import {
  cancelApiKey,
  createApiKey,
  listApiKeys,
} from '@/features/api-keys/api-keys-client'
import { changesSettled } from '@/lib/query-settled'

const CHANGES = ['api-keys', 'change'] as const

/** Read again each time the list is opened: nothing tells a tab that a key was used. */
export const apiKeysQuery = queryOptions({
  queryKey: ['api-keys'] as const,
  queryFn: ({ signal }) => listApiKeys(signal),
  staleTime: 0,
})

const { queryKey } = apiKeysQuery

/**
 * Makes a key and puts it at the top of the list, without the key itself: that
 * is only in the reply, which is forgotten as soon as nothing shows it. A list
 * that was still being read is read again, since it may lack the new key.
 */
export function createApiKeyOptions(client: QueryClient) {
  return mutationOptions({
    mutationKey: CHANGES,
    gcTime: 0,
    mutationFn: (asked: NewApiKey) => createApiKey(asked),
    onSuccess: async ({ token: _token, ...made }) => {
      await client.cancelQueries({ queryKey })
      const keys = client.getQueryData(queryKey)
      if (keys === undefined) {
        // Not waited for: the new key is shown as soon as it is made.
        void client.invalidateQueries({ queryKey })
        return
      }
      client.setQueryData(queryKey, [
        made,
        ...keys.filter(({ id }) => id !== made.id),
      ])
    },
  })
}

/** Takes the key out of the list at once; the list is read again when it could not be cancelled. */
export function cancelApiKeyOptions(client: QueryClient) {
  return mutationOptions({
    mutationKey: CHANGES,
    mutationFn: (id: string) => cancelApiKey(id),
    onMutate: async (id) => {
      await client.cancelQueries({ queryKey })
      client.setQueryData(queryKey, (keys) =>
        keys?.filter((key) => key.id !== id),
      )
    },
    onError: () => client.invalidateQueries({ queryKey }),
  })
}

/** Keys were made or cancelled somewhere else: reads them again once none are being changed here. */
export async function apiKeysChanged(client: QueryClient): Promise<void> {
  await changesSettled(client, CHANGES)
  await client.invalidateQueries({ queryKey })
}
