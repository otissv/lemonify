import { createFileRoute } from '@tanstack/react-router'

import { LibraryPage } from '@/features/library/library-page'
import { LibrarySearchSchema } from '@/features/library/library-search'

export const Route = createFileRoute('/library')({
  validateSearch: LibrarySearchSchema,
  component: LibraryPage,
})
