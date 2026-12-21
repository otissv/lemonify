import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { useCallback } from 'react'

import { sidebarTabTarget } from '@/features/app/sidebar-tab-nav'
import type { SidebarTab } from '@/store/ui-store'
import { useUiStore } from '@/store/ui-store'

const rootRoute = getRouteApi('__root__')

/** Shows a tab of the sidebar and goes to the document or workflow it was last on, or home when there is none. */
export function useShowSidebarTab(): (tab: SidebarTab) => void {
  const navigate = useNavigate()
  const { documents, workflows } = rootRoute.useLoaderData()
  const setTab = useUiStore((state) => state.setSidebarTab)

  return useCallback(
    (tab: SidebarTab) => {
      setTab(tab)
      const { visitTrail } = useUiStore.getState()
      const target = sidebarTabTarget(tab, visitTrail, documents, workflows)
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
    [setTab, documents, workflows, navigate],
  )
}
