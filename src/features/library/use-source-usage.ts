import { useQuery } from '@tanstack/react-query'
import type { UseQueryResult } from '@tanstack/react-query'

import type { NamedItem } from '@/features/pipeline/named-item'
import { imageUsageQuery } from '@/features/sources/images-queries'
import { errorMessage } from '@/lib/error-message'

const USAGE_FAILED = 'What uses this image could not be found.'
const NO_ID = ''

export type SourceUsage =
  | { state: 'loading' }
  | { state: 'ready'; users: ReadonlyArray<NamedItem> }
  | { state: 'failed'; error: string }

/** What the answer to who uses an item says of it so far. */
export function usageOf(
  {
    data,
    error,
  }: Pick<UseQueryResult<ReadonlyArray<NamedItem>>, 'data' | 'error'>,
  failed: string,
): SourceUsage {
  if (data !== undefined) return { state: 'ready', users: data }
  if (error !== null) {
    return { state: 'failed', error: errorMessage(error, failed) }
  }
  return { state: 'loading' }
}

/** The documents and workflows that use one library image; none is read without an image. */
export function useSourceUsage(
  sourceId: string | undefined,
): SourceUsage | undefined {
  const usage = useQuery({
    ...imageUsageQuery(sourceId ?? NO_ID),
    enabled: sourceId !== undefined,
  })
  return sourceId === undefined ? undefined : usageOf(usage, USAGE_FAILED)
}
