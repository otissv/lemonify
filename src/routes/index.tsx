import { createFileRoute } from '@tanstack/react-router'

import { HomePage, RECENT_IMAGES } from '@/features/app/home-page'

export const Route = createFileRoute('/')({
  loader: async ({ context: { queryClient }, preload }) => {
    if (!preload) await queryClient.prefetchQuery(RECENT_IMAGES)
  },
  component: HomePage,
})
