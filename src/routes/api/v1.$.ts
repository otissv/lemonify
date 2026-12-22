import { createFileRoute } from '@tanstack/react-router'
import { getRequestIP } from '@tanstack/react-start/server'

import { getRuntime } from '@/server/http/runtime'

const UNKNOWN_ADDRESS = 'unknown'

/** Every address of the API; the contract in `src/features/api/contract.ts` lists them. */
async function handleApi({ request }: { request: Request }): Promise<Response> {
  const { api } = await getRuntime()
  return api.handle(request, getRequestIP() ?? UNKNOWN_ADDRESS)
}

export const Route = createFileRoute('/api/v1/$')({
  server: {
    handlers: {
      GET: handleApi,
      POST: handleApi,
      PUT: handleApi,
      PATCH: handleApi,
      DELETE: handleApi,
    },
  },
})
