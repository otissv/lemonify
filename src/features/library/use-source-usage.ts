import { useEffect, useState } from 'react'

import { getSourceUsage } from '@/features/sources/source-functions'
import { errorMessage } from '@/lib/error-message'
import type { ItemUser } from '@/server/services/used-items'

const USAGE_FAILED = 'What uses this image could not be found.'

export type SourceUsage =
  | { state: 'loading' }
  | { state: 'ready'; users: ReadonlyArray<ItemUser> }
  | { state: 'failed'; error: string }

/**
 * The documents and workflows that use the image, read again whenever
 * `version` changes (after something on the page may have changed it). None
 * is read without an image.
 */
export function useSourceUsage(
  sourceId: string | undefined,
  version: number,
): SourceUsage | undefined {
  const [usage, setUsage] = useState<SourceUsage | undefined>(undefined)

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` asks for the usage again
  useEffect(() => {
    if (sourceId === undefined) {
      setUsage(undefined)
      return
    }
    let current = true
    setUsage({ state: 'loading' })
    getSourceUsage({ data: { id: sourceId } }).then(
      (users) => {
        if (current) setUsage({ state: 'ready', users })
      },
      (caught: unknown) => {
        if (current)
          setUsage({
            state: 'failed',
            error: errorMessage(caught, USAGE_FAILED),
          })
      },
    )
    return () => {
      current = false
    }
  }, [sourceId, version])

  return usage
}
