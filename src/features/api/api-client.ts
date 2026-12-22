import { ORPCError, createORPCClient } from '@orpc/client'
import type { ContractRouterClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi-client'
import { OpenAPILink } from '@orpc/openapi-client/fetch'
import { createTanstackQueryUtils } from '@orpc/tanstack-query'
import type { RouterUtils } from '@orpc/tanstack-query'
import { z } from 'zod'

import { apiContract } from '@/features/api/contract'

export type ApiClient = JsonifiedClient<
  ContractRouterClient<typeof apiContract>
>

type ApiClientOptions = {
  /** Where the API is, its version included: `https://…/api/v1`. */
  url: string
  /** Replaces the browser's own `fetch`. */
  fetch?: (request: Request) => Promise<Response>
}

const failureSchema = z.object({ error: z.string() })

/** The API's own error replies, as an error that carries the message and status. */
function readFailure(
  body: unknown,
  { status }: { status: number },
): ORPCError<string, unknown> | null {
  const failure = failureSchema.safeParse(body)
  if (!failure.success) return null
  return new ORPCError('FAILED', { status, message: failure.data.error })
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
