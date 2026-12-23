import { createFileRoute } from '@tanstack/react-router'

import {
  HomePage,
  RECENT_IMAGES,
  RECENT_WORKFLOWS,
} from '@/features/app/home-page'

export const Route = createFileRoute('/')({
  loader: async ({ context: { queryClient }, preload }) => {
    if (preload) return
    await Promise.all([
      queryClient.prefetchQuery(RECENT_IMAGES),
      queryClient.prefetchQuery(RECENT_WORKFLOWS),
    ])
  },
  component: HomePage,
})
