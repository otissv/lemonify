import { useCallback } from 'react'

import { createDocument } from '@/features/documents/documents-client'
import { useShowNewDocument } from '@/features/documents/use-new-document'

/** Makes a new document on a library image and opens it; throws when it cannot. */
export function useOpenAsDocument(): (sourceId: string) => Promise<void> {
  const show = useShowNewDocument()
  return useCallback(
    async (sourceId) => show(await createDocument({ sourceId })),
    [show],
  )
}
