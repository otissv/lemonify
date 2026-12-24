import { OpenAPIHandler } from '@orpc/openapi/fetch'
import type { AnyContractRouter } from '@orpc/contract'
import type { Router } from '@orpc/server'

import { API_PREFIX } from '@/features/api/api-address'
import { REQUEST_ID_HEADER } from '@/features/api/endpoint'
import { TAB_HEADER, tabIdSchema } from '@/features/realtime/realtime-events'

import { guardAddress } from '../http/guard.ts'
import type { HttpRuntime } from '../http/guard.ts'
import { withHeaders } from '../limits/limit-headers.ts'
import { inRequest, withTab } from '../http/request-scope.ts'
import { KEPT_FOREVER } from '../http/stream-response.ts'
import { StreamedFile } from '../http/streamed-file.ts'
import type { ApiContext } from './api-base.ts'
import {
  asApiError,
  encodeFailure,
  failed,
  nothingHere,
  wrongMethod,
} from './api-failure.ts'
import { addressesOf, endpointsAt } from './api-addresses.ts'
import type { Address } from './api-addresses.ts'

const NO_ENDPOINT = '/*'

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
  const addresses = addressesOf(contract)
  const handler = new OpenAPIHandler<ApiContext>(router, {
    customErrorResponseBodyEncoder: encodeFailure,
    rootInterceptors: [
      (options) => {
        const { request, kind } = options.context
        const { body } = request
        if (body === null || kind !== 'upload') return options.next()
        // The body is a file, whatever its type says; oRPC would read all of it into memory first.
        return options.next({
          ...options,
          request: { ...options.request, body: async () => body },
        })
      },
    ],
    clientInterceptors: [
      async ({ next, context }) => {
        const { method, url } = context.request
        const path = new URL(url).pathname
        const started = Date.now()
        try {
          const answer = await next()
          logger.info('api', { method, path, ms: Date.now() - started })
          if (!(answer instanceof StreamedFile)) return answer
          context.file = answer
          return undefined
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
    here: ReadonlyArray<Address>,
  ): Promise<Response> {
    const { method, url } = request
    const path = new URL(url).pathname.slice(API_PREFIX.length)
    const endpoint = here.find((each) => each.method === method)
    const kind = endpoint?.kind ?? 'default'
    try {
      await guardAddress(
        guard,
        { headers: request.headers, address, answer: headers },
        kind,
      )
    } catch (error) {
      return failed(asApiError(error, logger, { method, path }))
    }
    const context: ApiContext = { request, address, kind, answer: headers }
    const { matched, response } = await handler.handle(request, {
      prefix: API_PREFIX,
      context,
    })
    // oRPC would read the whole file into memory first.
    if (context.file !== undefined) return context.file.response()
    if (matched) {
      if (response.ok && endpoint?.isImmutable === true)
        headers.set('Cache-Control', KEPT_FOREVER)
      return response
    }
    return here.length === 0
      ? nothingHere()
      : wrongMethod(here.map((each) => each.method))
  }

  /** Answers, and adds the answer to its endpoint's in the metrics; an address nothing is at has none of its own. */
  async function counted(
    request: Request,
    address: string,
    headers: Headers,
  ): Promise<Response> {
    const { method, url } = request
    const path = new URL(url).pathname.slice(API_PREFIX.length)
    const here = endpointsAt(addresses, path)
    const started = Date.now()
    const response = await answer(request, address, headers, here)
    guard.metrics.answered({
      method,
      route: `${API_PREFIX}${here[0]?.path ?? NO_ENDPOINT}`,
      status: response.status,
      ms: Date.now() - started,
      isTimeOwn: !here.some(({ kind }) => kind === 'upload'),
    })
    return response
  }

  return {
    handle: (request, address) =>
      inRequest(async (requestId) => {
        const headers = new Headers({ [REQUEST_ID_HEADER]: requestId })
        const tab = tabIdSchema.safeParse(request.headers.get(TAB_HEADER))
        const answered = () => counted(request, address, headers)
        const response = await (tab.success
          ? withTab(tab.data, answered)
          : answered())
        return withHeaders(response, headers)
      }),
  }
}
