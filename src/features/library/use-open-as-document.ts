import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { useShowItem } from '@/features/app/use-show-item'
import { createDocumentOptions } from '@/features/documents/new-document-mutations'

/** Makes a new document on a library image and opens it; throws when it cannot. */
export function useOpenAsDocument(): (sourceId: string) => Promise<void> {
  const show = useShowItem()
  const { mutateAsync: create } = useMutation(
    createDocumentOptions(useQueryClient()),
  )
  return useCallback(
    async (sourceId) => {
      const { id } = await create({ sourceId })
      await show({ kind: 'document', id })
    },
    [create, show],
  )
}
