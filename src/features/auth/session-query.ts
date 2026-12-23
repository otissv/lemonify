import { queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import { getSessionFn } from '@/features/auth/session-functions'
import type { Actor } from '@/server/domain/actor'

const sessionQuery = queryOptions({
  queryKey: ['session'],
  queryFn: () => getSessionFn(),
})

/** The page each tab last asked who is signed in for. */
const askedFor = new WeakMap<QueryClient, string>()

/**
 * Who is signed in, asked once for each page visited: not while a link is only
 * pointed at (decision 5 of the server data to-do), nor when the same page
 * changes its address, as a search does.
 */
export function signedInActor(
  client: QueryClient,
  { pathname, preload }: { pathname: string; preload: boolean },
): Promise<Actor | null> {
  const isVisit = !preload && askedFor.get(client) !== pathname
  if (isVisit) askedFor.set(client, pathname)
  return client.fetchQuery({
    ...sessionQuery,
    staleTime: isVisit ? 0 : Infinity,
  })
}

/** After signing in or out: drops everything read for whoever was signed in before. */
export function forgetPerson(client: QueryClient): void {
  askedFor.delete(client)
  client.clear()
}
