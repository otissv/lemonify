import { OpenAPIHandler } from '@orpc/openapi/fetch'
import { ORPCError } from '@orpc/server'

import { API_PREFIX } from '@/features/api/contract'

import { INVALID_REQUEST, describeFailure } from '../http/client-error.ts'
import type { AppResponse } from '../http/client-error.ts'
import { notFoundResponse } from '../http/api-methods.ts'
import { createApiRouter } from './api-router.ts'
import type { ApiContext, ApiDependencies } from './api-router.ts'

const BAD_REQUEST = 'BAD_REQUEST'

export type Api = {
  handle(request: Request, address: string): Promise<Response>
}

function errorBody(error: ORPCError<string, unknown>): AppResponse<never> {
  const unreadable = error.code === BAD_REQUEST
  return { data: [], error: unreadable ? INVALID_REQUEST : error.message }
}

/** The API at `/api/v1`: finds the endpoint a request is for, runs it, and answers failures as every route does. */
export function createApi(dependencies: ApiDependencies): Api {
  const { logger } = dependencies.guard
  const handler = new OpenAPIHandler<ApiContext>(
    createApiRouter(dependencies),
    {
      customErrorResponseBodyEncoder: errorBody,
      clientInterceptors: [
        async ({ next, context: { request } }) => {
          const { method, url } = request
          const path = new URL(url).pathname
          const started = Date.now()
          try {
            const answer = await next()
            logger.info('api', { method, path, ms: Date.now() - started })
            return answer
          } catch (error) {
            const { status, message } = describeFailure(error, logger, {
              method,
              path,
            })
            throw new ORPCError('FAILED', { status, message, cause: error })
          }
        },
      ],
    },
  )
  return {
    async handle(request, address) {
      const { matched, response } = await handler.handle(request, {
        prefix: API_PREFIX,
        context: { request, address },
      })
      return matched ? response : notFoundResponse()
    },
  }
}
