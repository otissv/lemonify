import { createFileRoute } from '@tanstack/react-router'
import { getRequestIP } from '@tanstack/react-start/server'

import { guardAuthRequest } from '@/server/http/auth-guard'
import { getRuntime } from '@/server/http/runtime'
import { withHeaders } from '@/server/limits/limit-headers'

const UNKNOWN_ADDRESS = 'unknown'

async function handleAuth({
  request,
}: {
  request: Request
}): Promise<Response> {
  const runtime = await getRuntime()
  const answer = new Headers()
  const refused = await guardAuthRequest(
    runtime.rateLimiter,
    request,
    getRequestIP() ?? UNKNOWN_ADDRESS,
    answer,
  )
  if (refused !== null) return refused
  return withHeaders(await runtime.app.auth.handle(request), answer)
}

export const Route = createFileRoute('/api/auth/$')({
  server: { handlers: { GET: handleAuth, POST: handleAuth } },
})
