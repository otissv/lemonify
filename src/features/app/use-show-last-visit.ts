import { useQueryClient } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useCallback } from 'react'

import { useShowItem } from '@/features/app/use-show-item'
import { lastVisitTarget } from '@/features/app/visit-target'
import { documentListQuery } from '@/features/documents/documents-queries'
import type { VisitedKind } from '@/features/documents/visit-trail'
import { useUiStore } from '@/store/ui-store'

const rootRoute = getRouteApi('__root__')
const NEWEST = documentListQuery({ sort: 'changed', limit: 1 })

/** Goes to the document or workflow last visited, or the newest, or home when there is none. */
export function useShowLastVisit(): (kind: VisitedKind) => void {
  const client = useQueryClient()
  const showItem = useShowItem()
  const { workflows } = rootRoute.useLoaderData()

  return useCallback(
    (kind: VisitedKind) => {
      const { visitTrail } = useUiStore.getState()
      const newestOf = async (): Promise<string | undefined> => {
        if (kind === 'document') {
          return (await client.fetchQuery(NEWEST)).items[0]?.id
        }
        let newest = workflows[0]
        for (const workflow of workflows) {
          if (newest === undefined || workflow.updatedAt > newest.updatedAt) {
            newest = workflow
          }
        }
        return newest?.id
      }
      void lastVisitTarget(kind, visitTrail, newestOf).then(showItem)
    },
    [client, showItem, workflows],
  )
}
