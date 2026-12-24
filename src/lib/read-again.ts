import type {
  FetchQueryOptions,
  Query,
  QueryClient,
  QueryKey,
} from '@tanstack/react-query'

function ignore(): void {}

/** Reads a query again from the start with the options it was last given, in place of a read of it still going on, which may have begun before what it reads changed. How it went is in the query. */
export async function readQueryAgain<TData, TKey extends QueryKey>(
  query: Query<TData, Error, TData, TKey>,
  options?: Parameters<Query<TData, Error, TData, TKey>['fetch']>[0],
): Promise<void> {
  if (query.state.fetchStatus !== 'idle') void query.cancel({ silent: true })
  await query.fetch(options).then(ignore, ignore)
}

/** Reads what `options` asks for again, as `readQueryAgain` does. */
export function readAgain<TData, TKey extends QueryKey>(
  client: QueryClient,
  options: FetchQueryOptions<TData, Error, TData, TKey>,
): Promise<void> {
  const asked = client.defaultQueryOptions(options)
  return readQueryAgain(client.getQueryCache().build(client, asked), asked)
}
