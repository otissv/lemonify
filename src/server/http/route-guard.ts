import '@tanstack/react-start/server-only'

import { getRequestIP } from '@tanstack/react-start/server'

import type { Actor } from '../domain/actor.ts'
import { errorResponse } from './client-error.ts'
import { guardRequest } from './guard.ts'
import { withHeaders } from '../limits/limit-headers.ts'
import type { RequestKind } from '@/features/api/request-kind'
import { getRuntime } from './runtime.ts'
import type { WebRuntime } from './runtime.ts'

const UNKNOWN_ADDRESS = 'unknown'

export type GuardedRouteContext<TParams> = {
  request: Request
  params: TParams
  actor: Actor
  runtime: WebRuntime
}

/**
 * Wraps an API route handler with the same checks as a protected server
 * function, and answers failures as `{ data: [], error }`. API routes use
 * this instead of reading the request themselves.
 */
export function protectedRoute<TParams>(
  limit: RequestKind,
  handler: (context: GuardedRouteContext<TParams>) => Promise<Response>,
): (context: { request: Request; params: TParams }) => Promise<Response> {
  return async ({ request, params }) => {
    const runtime = await getRuntime()
    const route = new URL(request.url).pathname
    const answer = new Headers()
    try {
      const actor = await guardRequest(
        runtime,
        {
          headers: request.headers,
          address: getRequestIP() ?? UNKNOWN_ADDRESS,
          answer,
        },
        { requireActor: true, limit },
      )
      if (actor === null) throw new Error('A signed-in User is required.')
      const started = Date.now()
      const response = await handler({ request, params, actor, runtime })
      runtime.logger.info('route', {
        method: request.method,
        path: route,
        status: response.status,
        userId: actor.userId,
        ms: Date.now() - started,
      })
      return withHeaders(response, answer)
    } catch (error) {
      return errorResponse(
        error,
        runtime.logger,
        { method: request.method, path: route },
        answer,
      )
    }
  }
}
