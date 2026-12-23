import { appApi } from '@/features/api/app-api'
import type { Page } from '@/features/lists/list-query'
import type { ResultUsage, ResultView } from '@/features/results/result'
import type { ResultListQuery } from '@/features/results/result-requests'

export function listResults(
  query: ResultListQuery,
  signal?: AbortSignal,
): Promise<Page<ResultView>> {
  return appApi.results.list({ query }, { signal })
}

export function getResultUsage(signal?: AbortSignal): Promise<ResultUsage> {
  return appApi.results.usage(undefined, { signal })
}

export async function deleteResult(id: string): Promise<void> {
  await appApi.results.delete({ params: { id } })
}
