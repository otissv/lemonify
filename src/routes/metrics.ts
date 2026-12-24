import { createFileRoute } from '@tanstack/react-router'

import { handleMetrics } from '@/server/http/metrics-route'

export const Route = createFileRoute('/metrics')({
  server: { handlers: { GET: handleMetrics } },
})
