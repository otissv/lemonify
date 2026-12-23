import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import {
  getKeybindings,
  saveKeybindings,
} from '@/features/keybindings/keybindings-client'
import type { KeybindingsFile } from '@/features/keybindings/keybindings-file'
import { keybindingsView } from '@/features/keybindings/keybindings-view'
import { changesSettled } from '@/lib/query-settled'

const SAVES = ['keybindings', 'save'] as const

export const keybindingsQuery = queryOptions({
  queryKey: ['keybindings'] as const,
  queryFn: () => getKeybindings(),
})

const { queryKey } = keybindingsQuery

/**
 * Replaces everything the person changed. The new keys are in force at once
 * (decision 6 of the server data to-do); when they are refused the server's
 * are read again, since they may have been saved elsewhere and the next try is
 * made on those. Saves are sent one at a time, each on what the one before it
 * left.
 */
export function saveKeybindingsOptions(client: QueryClient) {
  return mutationOptions({
    mutationKey: SAVES,
    scope: { id: SAVES.join('.') },
    mutationFn: async (overrides: KeybindingsFile) => {
      const { updatedAt } = await client.ensureQueryData(keybindingsQuery)
      return saveKeybindings({ revision: updatedAt, overrides })
    },
    onMutate: async (overrides) => {
      await client.cancelQueries({ queryKey })
      client.setQueryData(queryKey, (held) =>
        held === undefined
          ? undefined
          : keybindingsView(overrides, held.updatedAt),
      )
    },
    onSuccess: (saved) => {
      const isLast = client.isMutating({ mutationKey: SAVES }) === 1
      client.setQueryData(queryKey, (held) =>
        held === undefined || isLast
          ? saved
          : { ...held, updatedAt: saved.updatedAt },
      )
    },
    onError: () => client.invalidateQueries({ queryKey }),
  })
}

/** The keys were saved somewhere else: reads them again once none are being saved here. */
export async function keybindingsChanged(client: QueryClient): Promise<void> {
  await changesSettled(client, SAVES)
  await client.invalidateQueries({ queryKey })
}
