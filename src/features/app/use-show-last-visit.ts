import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { useCallback } from 'react'

import { lastVisitTarget } from '@/features/app/visit-target'
import type { VisitedKind } from '@/features/documents/visit-trail'
import { useUiStore } from '@/store/ui-store'

const rootRoute = getRouteApi('__root__')

/** Goes to the document or workflow last visited, or the newest, or home when there is none. */
export function useShowLastVisit(): (kind: VisitedKind) => void {
  const navigate = useNavigate()
  const { documents, workflows } = rootRoute.useLoaderData()

  return useCallback(
    (kind: VisitedKind) => {
      const { visitTrail } = useUiStore.getState()
      const target = lastVisitTarget(kind, visitTrail, documents, workflows)
      if (target.kind === 'home') {
        void navigate({ to: '/' })
        return
      }
      if (target.kind === 'document') {
        void navigate({ to: '/documents/$id', params: { id: target.id } })
        return
      }
      void navigate({ to: '/workflows/$id', params: { id: target.id } })
    },
    [documents, workflows, navigate],
  )
}
