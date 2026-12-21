import { createFileRoute } from '@tanstack/react-router'

import { LutsPage } from '@/features/luts/luts-page'

export const Route = createFileRoute('/luts')({
  component: LutsPage,
})
