import {
  createCsrfMiddleware,
  createMiddleware,
  createServerOnlyFn,
  createStart,
} from '@tanstack/react-start'

import { needsOriginCheck } from '@/features/api/origin-check'
import type { AnsweredRequest } from '@/server/metrics/request-metrics'

/**
 * Applies to every request the app handles, pages and the API alike, so no
 * endpoint can forget it. A request that changes data with
 * the session cookie must come from this site: its Sec-Fetch-Site says same-origin, or its
 * Origin is one of the trusted origins. Requests with none of those headers
 * are not made by a browser, so they cannot be a cross-site forgery, and the
 * session check still applies to them.
 */
const isTrustedOrigin = createServerOnlyFn(
  async (origin: string): Promise<boolean> => {
    const { getRuntime } = await import('@/server/http/runtime')
    const { app } = await getRuntime()
    return app.config.trustedOrigins.includes(origin)
  },
)

/** The API answers a refusal in its own shape, as it does every other failure. */
const refuseCrossSite = createServerOnlyFn(
  async (request: Request): Promise<Response> => {
    const { API_PREFIX } = await import('@/features/api/api-address')
    if (!new URL(request.url).pathname.startsWith(`${API_PREFIX}/`)) {
      return new Response('Forbidden', { status: 403 })
    }
    const { crossSiteRefused } = await import('@/server/api/api-failure')
    return crossSiteRefused()
  },
)

const csrf = createCsrfMiddleware({
  filter: ({ request }) => needsOriginCheck(request),
  origin: (origin) => isTrustedOrigin(origin),
  allowRequestsWithoutOriginCheck: true,
  failureResponse: ({ request }) => refuseCrossSite(request),
})

/** Gives every request an id, in its response and in every log line and Job it causes. */
const requestIds = createMiddleware({ type: 'request' }).server(
  async ({ next }) => {
    const [{ inRequest }, { REQUEST_ID_HEADER }] = await Promise.all([
      import('@/server/http/request-scope'),
      import('@/features/api/endpoint'),
    ])
    return inRequest(async (requestId) => {
      const result = await next()
      const { applySecurityHeaders } = await import(
        '@/server/http/security-headers'
      )
      return {
        ...result,
        response: applySecurityHeaders(result.response, {
          [REQUEST_ID_HEADER]: requestId,
        }),
      }
    })
  },
)

/** Adds a page to the metrics; the API, signing in and agents add their own answers. */
const addToMetrics = createServerOnlyFn(
  async (answered: AnsweredRequest): Promise<void> => {
    const { getRuntime } = await import('@/server/http/runtime')
    const { metrics } = await getRuntime()
    metrics.answered(answered)
  },
)

const securityHeaderSettings = createServerOnlyFn(
  async (): Promise<{ realtimeUrl: string; secure: boolean }> => {
    const { getRuntime } = await import('@/server/http/runtime')
    const { app } = await getRuntime()
    return {
      realtimeUrl: app.config.realtime.url,
      secure: new URL(app.config.baseUrl).protocol === 'https:',
    }
  },
)

/**
 * Gives every response the hardening headers, pages and the API alike. The nonce goes into the request context so the router can
 * put it on the scripts it renders, which is what the CSP allows to run.
 */
const securityHeaders = createMiddleware({ type: 'request' }).server(
  async ({ next, request }) => {
    const { SYSTEM_HEADERS, isSystemPath } = await import(
      '@/server/http/system-routes'
    )
    const {
      applySecurityHeaders,
      createNonce,
      securityHeaders: headersFor,
    } = await import('@/server/http/security-headers')
    const nonce = createNonce()
    const { countPage } = await import('@/server/http/count-page')
    const result = await countPage(request, addToMetrics, async () =>
      next({ context: { nonce } }),
    )
    if (isSystemPath(new URL(request.url).pathname)) {
      return {
        ...result,
        response: applySecurityHeaders(result.response, { ...SYSTEM_HEADERS }),
      }
    }
    const settings = await securityHeaderSettings()
    const headers = headersFor({
      nonce,
      ...settings,
      development: import.meta.env.DEV,
    })
    return {
      ...result,
      response: applySecurityHeaders(result.response, headers),
    }
  },
)

export const startInstance = createStart(() => ({
  requestMiddleware: [requestIds, securityHeaders, csrf],
}))
