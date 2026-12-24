import { createFileRoute } from '@tanstack/react-router'

import { upResponse } from '@/server/http/system-routes'

/** The server is up. It asks nothing of the database, so a slow one does not get a working server restarted. */
export const Route = createFileRoute('/health')({
  server: { handlers: { GET: () => upResponse() } },
})
