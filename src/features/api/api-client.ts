import { ORPCError, createORPCClient } from '@orpc/client'
import type { ContractRouterClient } from '@orpc/contract'
import { OpenAPILink } from '@orpc/openapi-client/fetch'
import { createTanstackQueryUtils } from '@orpc/tanstack-query'
import type { RouterUtils } from '@orpc/tanstack-query'
import { z } from 'zod'

import { apiContract } from '@/features/api/contract'
import { failureSchema } from '@/features/api/failure'

/** Typed as the contract says: every answer in it is plain JSON or a file, so nothing changes on the way. */
export type ApiClient = ContractRouterClient<typeof apiContract>

type ApiClientOptions = {
  /** Where the API is, its version included: `https://…/api/v1`. */
  url: string | (() => string)
  /** Replaces the browser's own `fetch`. */
  fetch?: (request: Request) => Promise<Response>
}

/** An app built before a code was added still reads the rest of the reply. */
const replySchema = failureSchema.extend({ code: z.string() })

/** The API's own error replies, as an error that carries the message, status, code and the value that was wrong. */
function readFailure(
  body: unknown,
  { status }: { status: number },
): ORPCError<string, unknown> | null {
  const failure = replySchema.safeParse(body)
  if (!failure.success) return null
  const { code, error, field, requestId } = failure.data
  return new ORPCError(code, {
    status,
    message: error,
    data: { field, requestId },
  })
}

export function createApiClient({ url, fetch }: ApiClientOptions): ApiClient {
  return createORPCClient(
    new OpenAPILink(apiContract, {
      url,
      fetch,
      customErrorResponseBodyDecoder: readFailure,
    }),
  )
}

/** The query keys, query options and mutation options of every endpoint, for TanStack Query. */
export function createApiQueries(client: ApiClient): RouterUtils<ApiClient> {
  return createTanstackQueryUtils(client)
}
