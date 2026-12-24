import { getRequestIP } from '@tanstack/react-start/server'

import { withHeaders } from '../limits/limit-headers.ts'
import { guardAuthRequest } from './auth-guard.ts'
import { authRouteName } from './auth-route-name.ts'
import { getRuntime } from './runtime.ts'
import type { WebRuntime } from './runtime.ts'

const UNKNOWN_ADDRESS = 'unknown'

async function answer(
  { rateLimiter, app }: WebRuntime,
  request: Request,
): Promise<Response> {
  const headers = new Headers()
  const refused = await guardAuthRequest(
    rateLimiter,
    request,
    getRequestIP() ?? UNKNOWN_ADDRESS,
    headers,
  )
  if (refused !== null) return refused
  return withHeaders(await app.auth.handle(request), headers)
}

/** Answers a request that Better Auth handles: signing in, and what agents ask to be let in. */
export async function handleAuth({
  request,
}: {
  request: Request
}): Promise<Response> {
  const runtime = await getRuntime()
  const started = Date.now()
  const response = await answer(runtime, request)
  runtime.metrics.answered({
    method: request.method,
    route: authRouteName(new URL(request.url).pathname),
    status: response.status,
    ms: Date.now() - started,
  })
  return response
}
