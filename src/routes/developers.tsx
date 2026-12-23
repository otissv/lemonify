import { createFileRoute } from '@tanstack/react-router'

import { DevelopersPage } from '@/features/api-docs/developers-page'

export const Route = createFileRoute('/developers')({
  head: () => ({ meta: [{ title: 'The Lemonify API' }] }),
  component: DevelopersPage,
})
