import { createFileRoute } from '@tanstack/react-router'

import { handleAuth } from '@/server/http/auth-route'

export const Route = createFileRoute('/api/auth/$')({
  server: { handlers: { GET: handleAuth, POST: handleAuth } },
})
