import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import type { Page } from '@/features/lists/list-query'
import { clearUnusedResults } from '@/features/render/renders-client'
import type { ResultView } from '@/features/results/result'
import { resultListQuerySchema } from '@/features/results/result-requests'
import type { ResultListQuery } from '@/features/results/result-requests'
import {
  deleteResult,
  getResultUsage,
  listResults,
} from '@/features/results/results-client'

/** Everything this tab has read about results. */
const RESULTS = ['results'] as const
const LISTS = [...RESULTS, 'list'] as const

/** One page of the results, as asked for; what is left out is what the API takes it to be. */
export function resultListQuery(asked: Partial<ResultListQuery>) {
  const query: ResultListQuery = resultListQuerySchema.parse(asked)
  return queryOptions({
    queryKey: [...LISTS, query] as const,
    queryFn: ({ signal }) => listResults(query, signal),
  })
}

export const resultUsageQuery = queryOptions({
  queryKey: [...RESULTS, 'usage'],
  queryFn: ({ signal }) => getResultUsage(signal),
})

/** A result was made or deleted, here or somewhere else: reads the lists and the space used again. */
export function resultsChanged(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: RESULTS })
}

/** Takes the result out of the lists, and its bytes out of the space used, at once; both are read again when it may not be deleted. */
export function deleteResultOptions(client: QueryClient) {
  return mutationOptions({
    mutationFn: ({ id }: ResultView) => deleteResult(id),
    onMutate: async ({ id, bytes }) => {
      await client.cancelQueries({ queryKey: RESULTS })
      client.setQueriesData<Page<ResultView>>({ queryKey: LISTS }, (page) => {
        if (page === undefined) return page
        return { ...page, items: page.items.filter((each) => each.id !== id) }
      })
      client.setQueryData(resultUsageQuery.queryKey, (usage) =>
        usage === undefined
          ? usage
          : { ...usage, usedBytes: Math.max(0, usage.usedBytes - bytes) },
      )
    },
    onError: () => resultsChanged(client),
  })
}

/** Clears the AI results a document no longer uses. */
export function clearUnusedOptions(client: QueryClient) {
  return mutationOptions({
    mutationFn: (documentId: string) => clearUnusedResults(documentId),
    onSuccess: () => resultsChanged(client),
  })
}
