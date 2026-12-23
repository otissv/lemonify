import { useEffect, useState } from 'react'

import { getSourceUsage } from '@/features/sources/source-functions'
import { errorMessage } from '@/lib/error-message'
import type { NamedItem } from '@/features/pipeline/named-item'

const USAGE_FAILED = 'What uses this image could not be found.'

export type SourceUsage =
  | { state: 'loading' }
  | { state: 'ready'; users: ReadonlyArray<NamedItem> }
  | { state: 'failed'; error: string }

type ReadUsage = (request: {
  data: { id: string }
}) => Promise<ReadonlyArray<NamedItem>>

/**
 * The documents and workflows that use an item, read again whenever
 * `version` changes (after something on the page may have changed it). None
 * is read without an image.
 */
export function useUsage(
  read: ReadUsage,
  failed: string,
  id: string | undefined,
  version: number,
): SourceUsage | undefined {
  const [usage, setUsage] = useState<SourceUsage | undefined>(undefined)

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` asks for the usage again
  useEffect(() => {
    if (id === undefined) {
      setUsage(undefined)
      return
    }
    let current = true
    setUsage({ state: 'loading' })
    read({ data: { id } }).then(
      (users) => {
        if (current) setUsage({ state: 'ready', users })
      },
      (caught: unknown) => {
        if (current)
          setUsage({
            state: 'failed',
            error: errorMessage(caught, failed),
          })
      },
    )
    return () => {
      current = false
    }
  }, [id, version, read, failed])

  return usage
}

const readSourceUsage: ReadUsage = (request) => getSourceUsage(request)

/** What uses one library image; none is read without an image. */
export function useSourceUsage(
  sourceId: string | undefined,
  version: number,
): SourceUsage | undefined {
  return useUsage(readSourceUsage, USAGE_FAILED, sourceId, version)
}
