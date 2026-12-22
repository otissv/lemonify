import { apiContract } from '@/features/api/contract'

import { createApiRouter } from './api-router.ts'
import type { ApiDependencies } from './api-router.ts'
import { serveApi } from './api-server.ts'
import type { Api } from './api-server.ts'

export type { Api } from './api-server.ts'

/** The API at `/api/v1`: every endpoint of the contract, over the handlers. */
export function createApi(dependencies: ApiDependencies): Api {
  return serveApi(
    apiContract,
    createApiRouter(dependencies),
    dependencies.guard,
  )
}
