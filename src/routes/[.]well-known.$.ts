import { createFileRoute } from '@tanstack/react-router'

import { handleAuth } from '@/server/http/auth-route'

/** Where an agent finds out how to sign in: the fixed addresses of the OAuth specifications. */
export const Route = createFileRoute('/.well-known/$')({
  server: { handlers: { GET: handleAuth } },
})
