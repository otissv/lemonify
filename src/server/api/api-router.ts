import { implement } from '@orpc/server'
import type { Router } from '@orpc/server'

import { apiContract } from '@/features/api/contract'

import type { Handlers } from '../handlers/handlers.ts'
import { apiMiddleware } from './api-base.ts'
import type { ApiChecks, ApiContext } from './api-base.ts'

export type ApiDependencies = ApiChecks & { handlers: Handlers }

/** Each endpoint, behind the checks they all share, calling its one handler. */
export function createApiRouter({
  handlers,
  ...checks
}: ApiDependencies): Router<typeof apiContract, ApiContext> {
  const { identify, once } = apiMiddleware(checks)
  const api = implement(apiContract)
    .$context<ApiContext>()
    .use(identify)
    .use(once)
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
