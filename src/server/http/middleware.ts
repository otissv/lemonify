import { createMiddleware } from '@tanstack/react-start'
import {
  getRequest,
  getRequestIP,
  setResponseHeader,
} from '@tanstack/react-start/server'
import type { Actor } from '../domain/actor.ts'
import { describeFailure } from './client-error.ts'
import { guardRequest } from './guard.ts'
import type { RequestKind } from '@/features/api/request-kind'
import { getRuntime } from './runtime.ts'

const UNKNOWN_ADDRESS = 'unknown'

/**
 * Turns every failure into a plain-words error before it leaves the server:
 * deliberate errors keep their message, anything else is logged and replaced
 * by a general one. Redirects and other non-error throws pass through.
 */
export const errorsMiddleware = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    try {
      return await next()
    } catch (error) {
      if (!(error instanceof Error)) throw error
      const runtime = await getRuntime()
      throw new Error(describeFailure(error, runtime.logger).message)
    }
  },
)

function guardMiddleware(requireActor: boolean, limit: RequestKind) {
  return createMiddleware({ type: 'function' }).server(async ({ next }) => {
    const runtime = await getRuntime()
    const request = getRequest()
    const answer = new Headers()
    let actor: Actor | null
    try {
      actor = await guardRequest(
        runtime,
        {
          headers: request.headers,
          address: getRequestIP() ?? UNKNOWN_ADDRESS,
          answer,
        },
        { requireActor, limit },
      )
    } finally {
      for (const [name, value] of answer) setResponseHeader(name, value)
    }
    const started = Date.now()
    const result = await next({ context: { actor } })
    runtime.logger.info('server function', {
      method: request.method,
      path: new URL(request.url).pathname,
      userId: actor?.userId ?? null,
      ms: Date.now() - started,
    })
    return result
  })
}

/** A signed-in User is required, and the User and address are rate limited. */
export function sessionMiddleware(limit: RequestKind = 'default') {
  return guardMiddleware(true, limit)
}

/** For the few functions that work before sign-in; the address is rate limited. */
export function publicMiddleware(limit: RequestKind = 'default') {
  return guardMiddleware(false, limit)
}
