import { createFileRoute } from '@tanstack/react-router'

import { LibraryPage } from '@/features/library/library-page'
import { loadLibrary, openSavedLibrary } from '@/features/library/library-route'
import { librarySearch } from '@/features/library/library-search'

export const Route = createFileRoute('/library')({
  validateSearch: librarySearch,
  beforeLoad: ({ location, preload }) => {
    if (!preload) openSavedLibrary(location.search)
  },
  loader: async ({ context: { queryClient }, location, preload }) => {
    if (!preload) await loadLibrary(queryClient, location.search)
  },
  component: LibraryPage,
})
