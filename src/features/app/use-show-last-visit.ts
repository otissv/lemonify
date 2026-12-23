import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { useShowItem } from '@/features/app/use-show-item'
import { lastVisitTarget } from '@/features/app/visit-target'
import { documentListQuery } from '@/features/documents/documents-queries'
import type { VisitedKind } from '@/features/documents/visit-trail'
import { workflowListQuery } from '@/features/workflows/workflows-queries'
import { useUiStore } from '@/store/ui-store'

const NEWEST = { sort: 'changed', limit: 1 } as const

/** Goes to the document or workflow last visited, or the newest, or home when there is none. */
export function useShowLastVisit(): (kind: VisitedKind) => void {
  const client = useQueryClient()
  const showItem = useShowItem()

  return useCallback(
    (kind: VisitedKind) => {
      const { visitTrail } = useUiStore.getState()
      const newestOf = async (): Promise<string | undefined> => {
        const { items } =
          kind === 'document'
            ? await client.fetchQuery(documentListQuery(NEWEST))
            : await client.fetchQuery(workflowListQuery(NEWEST))
        return items[0]?.id
      }
      void lastVisitTarget(kind, visitTrail, newestOf).then(showItem)
    },
    [client, showItem],
  )
}
