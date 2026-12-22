import { OpenAPIHandler } from '@orpc/openapi/fetch'
import type { AnyContractRouter } from '@orpc/contract'
import type { Router } from '@orpc/server'

import { API_PREFIX } from '@/features/api/contract'
import { REQUEST_ID_HEADER } from '@/features/api/endpoint'

import { guardAddress } from '../http/guard.ts'
import type { HttpRuntime } from '../http/guard.ts'
import { withHeaders } from '../limits/limit-headers.ts'
import { inRequest } from '../http/request-scope.ts'
import type { ApiContext } from './api-base.ts'
import {
  asApiError,
  encodeFailure,
  failed,
  nothingHere,
  wrongMethod,
} from './api-failure.ts'
import { endpointsAt } from './api-addresses.ts'

/** The bodies that are files, which go to the handler as they arrive. */
const FILE_TYPE = /^(image\/|application\/(octet-stream|zip)\b)/

export type Api = {
  handle(request: Request, address: string): Promise<Response>
}

/**
 * Serves a router's endpoints at `/api/v1`. Every request gets an id, which
 * its log lines, its Jobs and its answer carry; every failure is answered in
 * the one shape `failureSchema` describes.
 */
export function serveApi<TContract extends AnyContractRouter>(
  contract: TContract,
  router: Router<TContract, ApiContext>,
  guard: HttpRuntime,
): Api {
  const { logger } = guard
  const handler = new OpenAPIHandler<ApiContext>(router, {
    customErrorResponseBodyEncoder: encodeFailure,
    rootInterceptors: [
      (options) => {
        const { request } = options.context
        const { body } = request
        const type = request.headers.get('content-type') ?? ''
        if (body === null || !FILE_TYPE.test(type)) return options.next()
        // oRPC would read the whole file into memory first.
        return options.next({
          ...options,
          request: { ...options.request, body: async () => body },
        })
      },
    ],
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
          throw asApiError(error, logger, { method, path })
        }
      },
    ],
  })

  async function answer(
    request: Request,
    address: string,
    headers: Headers,
  ): Promise<Response> {
    const { method, url } = request
    const path = new URL(url).pathname.slice(API_PREFIX.length)
    const here = endpointsAt(contract, path)
    const kind = here.find((each) => each.method === method)?.kind ?? 'default'
    try {
      await guardAddress(
        guard,
        { headers: request.headers, address, answer: headers },
        kind,
      )
    } catch (error) {
      return failed(asApiError(error, logger, { method, path }))
    }
    const { matched, response } = await handler.handle(request, {
      prefix: API_PREFIX,
      context: { request, address, kind, answer: headers },
    })
    if (matched) return response
    return here.length === 0
      ? nothingHere()
      : wrongMethod(here.map((each) => each.method))
  }

  return {
    handle: (request, address) =>
      inRequest(async (requestId) => {
        const headers = new Headers({ [REQUEST_ID_HEADER]: requestId })
        const response = await answer(request, address, headers)
        return withHeaders(response, headers)
      }),
  }
}
