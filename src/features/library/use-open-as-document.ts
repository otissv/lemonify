import { useNavigate, useRouter } from '@tanstack/react-router'
import { useCallback } from 'react'

import { createDocument } from '@/features/documents/document-functions'

/** Makes a new document on a library image and opens it; throws when it cannot. */
export function useOpenAsDocument(): (sourceId: string) => Promise<void> {
  const navigate = useNavigate()
  const router = useRouter()

  return useCallback(
    async (sourceId: string): Promise<void> => {
      const document = await createDocument({ data: { sourceId } })
      await router.invalidate()
      await navigate({ to: '/documents/$id', params: { id: document.id } })
    },
    [navigate, router],
  )
}
