import { useMutationState } from '@tanstack/react-query'
import type { Mutation, MutationKey } from '@tanstack/react-query'
import { useMemo } from 'react'

import type { Selection } from '@/features/lists/selection'

function namedIn({
  state: { variables },
}: Mutation<unknown, Error, Selection>): ReadonlyArray<string> {
  return variables !== undefined && 'ids' in variables ? variables.ids : []
}

/** The items this tab is deleting with the mutations of this key: gone from the lists, but any the server keeps comes back. */
export function useLeaving(mutationKey: MutationKey): ReadonlyArray<string> {
  const deletes = useMutationState({
    filters: { mutationKey, status: 'pending' },
    select: namedIn,
  })
  return useMemo(() => deletes.flat(), [deletes])
}
