import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useMemo } from 'react'

import type { AiCatalogues } from '@/features/ai/ai-defaults'
import { useImageOpener } from '@/features/app/image-opener'
import { useShowItem } from '@/features/app/use-show-item'
import { useShowLastVisit } from '@/features/app/use-show-last-visit'
import { previousVisit } from '@/features/documents/visit-trail'
import type { ActionContext } from '@/features/keybindings/action-runner'
import type { Page } from '@/features/keybindings/actions'
import { useUiStore } from '@/store/ui-store'

/** What actions need from the page they run on, so the menu and the keys do exactly the same thing. */
export function useActionContext(
  page: Page,
  documentId: string | undefined,
  catalogues?: AiCatalogues,
): ActionContext {
  const queryClient = useQueryClient()
  const opener = useImageOpener()
  const navigate = useNavigate()
  const showItem = useShowItem()
  const closeDocumentVisit = useUiStore((state) => state.closeVisit)
  const showLastVisit = useShowLastVisit()

  return useMemo<ActionContext>(
    () => ({
      queryClient,
      page,
      documentId,
      catalogues,
      opener,
      closeDocument: (closing) => {
        const { visitTrail } = useUiStore.getState()
        closeDocumentVisit(closing)
        void showItem(previousVisit(visitTrail, closing))
      },
      showLibrary: () => {
        void navigate({ to: '/library' })
      },
      showLuts: () => {
        void navigate({ to: '/luts' })
      },
      showLastVisit,
    }),
    [
      queryClient,
      page,
      documentId,
      catalogues,
      opener,
      showItem,
      closeDocumentVisit,
      navigate,
      showLastVisit,
    ],
  )
}
