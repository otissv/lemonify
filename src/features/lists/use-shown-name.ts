import { useMutationState } from '@tanstack/react-query'
import type { MutationKey } from '@tanstack/react-query'

function newNameOf(variables: unknown, id: string): string | undefined {
  if (typeof variables !== 'object' || variables === null) return undefined
  if (!('row' in variables) || !('name' in variables)) return undefined
  const { row, name } = variables
  const isOfItem =
    typeof row === 'object' && row !== null && 'id' in row && row.id === id
  return isOfItem && typeof name === 'string' ? name : undefined
}

/** The name of one item as shown: the last one being saved, or `saved`. `detailsKey` names the changes to its list. */
export function useShownName(
  detailsKey: MutationKey,
  id: string,
  saved: string,
): string {
  const names = useMutationState({
    filters: { mutationKey: detailsKey, status: 'pending' },
    select: ({ state }) => newNameOf(state.variables, id),
  })
  let shown = saved
  for (const name of names) shown = name ?? shown
  return shown
}
