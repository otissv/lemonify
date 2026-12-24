import { createFileRoute } from '@tanstack/react-router'

import { handleReady } from '@/server/http/ready-route'

/** The database, Valkey and the workers can be used, so this server may be sent people. */
export const Route = createFileRoute('/health_/ready')({
  server: { handlers: { GET: handleReady } },
})
