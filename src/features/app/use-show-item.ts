import { useNavigate } from '@tanstack/react-router'
import { useCallback } from 'react'

import type { VisitedItem } from '@/features/documents/visit-trail'

/** Goes to a document or a workflow, or home when given none. */
export function useShowItem(): (
  item: VisitedItem | undefined,
) => Promise<void> {
  const navigate = useNavigate()
  return useCallback(
    (item) => {
      if (item === undefined) return navigate({ to: '/' })
      const params = { id: item.id }
      return item.kind === 'document'
        ? navigate({ to: '/documents/$id', params })
        : navigate({ to: '/workflows/$id', params })
    },
    [navigate],
  )
}
