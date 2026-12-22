import { implement } from '@orpc/server'
import type { Router } from '@orpc/server'

import { apiContract } from '@/features/api/contract'

import { UnauthorizedError } from '../errors.ts'
import type { Handlers } from '../handlers/handlers.ts'
import { guardRequest } from '../http/guard.ts'
import type { HttpRuntime } from '../http/guard.ts'

export type ApiContext = {
  request: Request
  /** Where the request came from, for the rate limit. */
  address: string
}

export type ApiDependencies = {
  guard: HttpRuntime
  handlers: Handlers
}

/** Each endpoint, behind the checks they all share, calling its one handler. */
export function createApiRouter({
  guard,
  handlers,
}: ApiDependencies): Router<typeof apiContract, ApiContext> {
  const api = implement(apiContract)
    .$context<ApiContext>()
    .use(async ({ context: { request, address }, next }) => {
      const actor = await guardRequest(
        guard,
        { headers: request.headers, address },
        { requireActor: true, limit: 'default' },
      )
      if (actor === null) throw new UnauthorizedError()
      return next({ context: { actor } })
    })
  return api.router({
    keybindings: {
      get: api.keybindings.get.handler(({ context: { actor } }) =>
        handlers.keybindings.get({ actor }),
      ),
      save: api.keybindings.save.handler(({ context: { actor }, input }) =>
        handlers.keybindings.save({ actor, body: input }),
      ),
    },
  })
}
