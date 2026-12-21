import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { useMemo } from 'react'

import type { AiCatalogues } from '@/features/ai/ai-defaults'
import { useImageOpener } from '@/features/app/image-opener'
import { useShowSidebarTab } from '@/features/app/use-show-sidebar-tab'
import { previousVisit } from '@/features/documents/visit-trail'
import type { ActionContext } from '@/features/keybindings/action-runner'
import type { Page } from '@/features/keybindings/actions'
import { useUiStore } from '@/store/ui-store'

const rootRoute = getRouteApi('__root__')

/** What actions need from the page they run on, so the menu and the keys do exactly the same thing. */
export function useActionContext(
  page: Page,
  documentId: string | undefined,
  catalogues?: AiCatalogues,
): ActionContext {
  const opener = useImageOpener()
  const navigate = useNavigate()
  const { documents, workflows } = rootRoute.useLoaderData()
  const closeDocumentVisit = useUiStore((state) => state.closeVisit)
  const showSidebarTab = useShowSidebarTab()

  return useMemo<ActionContext>(
    () => ({
      page,
      documentId,
      catalogues,
      opener,
      closeDocument: (closing) => {
        const { visitTrail } = useUiStore.getState()
        const previous = previousVisit(visitTrail, closing, [
          ...documents.map(({ id }) => ({ id, kind: 'document' as const })),
          ...workflows.map(({ id }) => ({ id, kind: 'workflow' as const })),
        ])
        closeDocumentVisit(closing)
        if (previous === undefined) {
          void navigate({ to: '/' })
          return
        }
        if (previous.kind === 'workflow') {
          void navigate({ to: '/workflows/$id', params: { id: previous.id } })
          return
        }
        void navigate({ to: '/documents/$id', params: { id: previous.id } })
      },
      showLibrary: () => {
        void navigate({ to: '/library' })
      },
      showLuts: () => {
        void navigate({ to: '/luts' })
      },
      showSidebarTab,
    }),
    [
      page,
      documentId,
      catalogues,
      opener,
      documents,
      workflows,
      closeDocumentVisit,
      navigate,
      showSidebarTab,
    ],
  )
}
