import { queryOptions } from '@tanstack/react-query'

import { getLutUsage } from '@/features/luts/lut-functions'

/** Starts the key of the answer to what uses a LUT, which a change to a document or workflow puts out of date as it does an image's. */
export const LUT_USAGE_KEY = ['luts', 'usage'] as const

/** The documents and workflows that use a LUT now. */
export function lutUsageQuery(id: string) {
  return queryOptions({
    queryKey: [...LUT_USAGE_KEY, id] as const,
    queryFn: ({ signal }) => getLutUsage({ data: { id }, signal }),
  })
}
