import { useEffect } from 'react'

import type { SourceSummary } from '@/features/documents/document'
import { SourcesStatus, useLibraryStore } from '@/store/library-store'

export interface LibrarySources {
  sources: ReadonlyArray<SourceSummary>
  /** Why the list could not be read, or null. */
  error: string | null
  /** Whether the list was read and holds no images. */
  empty: boolean
}

/** The library's images, read again each time a component using it is shown. */
export function useLibrarySources(): LibrarySources {
  const sources = useLibraryStore((state) => state.sources)
  const status = useLibraryStore((state) => state.status)
  const error = useLibraryStore((state) => state.error)
  const load = useLibraryStore((state) => state.load)

  useEffect(() => {
    void load()
  }, [load])

  return {
    sources,
    error,
    empty: status === SourcesStatus.Ready && sources.length === 0,
  }
}
