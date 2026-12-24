import { createFileRoute } from '@tanstack/react-router'
import { getRequestIP } from '@tanstack/react-start/server'

import { getRuntime } from '@/server/http/runtime'

const UNKNOWN_ADDRESS = 'unknown'

/** The one address agents use, whatever the tool. */
async function handleMcp({ request }: { request: Request }): Promise<Response> {
  const { mcp } = await getRuntime()
  return mcp.handle(request, getRequestIP() ?? UNKNOWN_ADDRESS)
}

export const Route = createFileRoute('/mcp')({
  server: {
    handlers: {
      GET: handleMcp,
      POST: handleMcp,
      PUT: handleMcp,
      PATCH: handleMcp,
      DELETE: handleMcp,
    },
  },
})
