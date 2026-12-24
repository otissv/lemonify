import { createHash } from 'node:crypto'

import { os } from '@orpc/server'

import { IDEMPOTENCY_KEY_HEADER, isRepeatable } from '@/features/api/endpoint'

import type { RequestKind } from '@/features/api/request-kind'

import type { Actor } from '../domain/actor.ts'
import { guardUser } from '../http/guard.ts'
import type { HttpRuntime } from '../http/guard.ts'
import { withCaller } from '../http/request-scope.ts'
import type { StreamedFile } from '../http/streamed-file.ts'
import type { IdempotencyService } from '../services/idempotency-service.ts'
import { endpointMetaOf } from './api-addresses.ts'

export type ApiContext = {
  request: Request
  /** Where the request came from, for the rate limit. */
  address: string
  /** How the endpoint counts against the limits. */
  kind: RequestKind
  /** The headers of the answer to come. */
  answer: Headers
  /** The file the endpoint answers with, if it answers with one. */
  file?: StreamedFile
}

export type ApiChecks = {
  guard: HttpRuntime
  idempotency: Pick<IdempotencyService, 'once'>
}

/** Keys in one order, so the same input always reads the same; a file is known by its name, type and size only. */
function comparable(_key: string, value: unknown): unknown {
  if (value instanceof ReadableStream) return 'stream'
  if (value instanceof Blob) return `${value.type}:${value.size}`
  if (value instanceof Headers) return undefined
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return value
  }
  return Object.fromEntries(
    Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  )
}

/** Says which request this is: its endpoint, address and input, and for a file the headers that describe it. */
function fingerprintOf(
  { url, method, headers }: Request,
  input: unknown,
): string {
  const { pathname, search } = new URL(url)
  const described = JSON.stringify(
    [
      method,
      pathname,
      search,
      headers.get('content-type'),
      headers.get('content-length'),
      headers.get('x-file-name'),
      input ?? null,
    ],
    comparable,
  )
  return createHash('sha256').update(described).digest('hex')
}

/**
 * The checks every endpoint shares, in order, once its address is let through.
 * `identify`: the User, or the API key that acts for them, is identified, rate
 * limited and refused what it may not do. What the endpoint allows is read from
 * the endpoint that runs, not looked up by its address again. `once`: a
 * request that makes or starts something is done once for its Idempotency-Key.
 */
export function apiMiddleware({ guard, idempotency }: ApiChecks) {
  const base = os.$context<ApiContext>()
  const identify = base.middleware(
    async ({
      context: { request, address, kind, answer },
      next,
      procedure,
    }) => {
      const { isRead, isPersonOnly, hasSecret } = endpointMetaOf(
        procedure['~orpc'].meta,
      )
      if (hasSecret) answer.set('Cache-Control', 'no-store')
      const { actor, caller } = await guardUser(
        guard,
        { headers: request.headers, address, answer },
        { limit: kind, isRead, isPersonOnly },
      )
      return withCaller(caller, () => next({ context: { actor } }))
    },
  )
  const once = os
    .$context<ApiContext & { actor: Actor }>()
    .middleware(
      async (
        { context: { request, actor }, next, procedure },
        input,
        output,
      ) => {
        const key = request.headers.get(IDEMPOTENCY_KEY_HEADER)
        if (key === null || !isRepeatable(request.method)) return next()
        const { hasSecret } = endpointMetaOf(procedure['~orpc'].meta)
        const answer = await idempotency.once(
          actor,
          { key, fingerprint: fingerprintOf(request, input) },
          async (): Promise<unknown> => (await next()).output,
          { keepsAnswer: !hasSecret },
        )
        return output(answer)
      },
    )
  return { identify, once }
}
