import { getRequestIP } from '@tanstack/react-start/server'

import { withHeaders } from '../limits/limit-headers.ts'
import { guardAuthRequest } from './auth-guard.ts'
import { getRuntime } from './runtime.ts'

const UNKNOWN_ADDRESS = 'unknown'

/** Answers a request that Better Auth handles: signing in, and what agents ask to be let in. */
export async function handleAuth({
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
