import { createFileRoute } from '@tanstack/react-router'

import { LutsPage } from '@/features/luts/luts-page'
import { loadLuts, lutsSearch, openSavedLuts } from '@/features/luts/luts-route'

export const Route = createFileRoute('/luts')({
  validateSearch: lutsSearch,
  beforeLoad: ({ location, preload }) => {
    if (!preload) openSavedLuts(location.search)
  },
  loader: async ({ context: { queryClient }, location, preload }) => {
    if (!preload) await loadLuts(queryClient, location.search)
  },
  component: LutsPage,
})
