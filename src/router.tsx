import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query'
import {
  createIsomorphicFn,
  getGlobalStartContext,
} from '@tanstack/react-start'

import { createQueryClient } from '@/features/app/query-client'

import { routeTree } from './routeTree.gen'

/** The nonce the security headers middleware made for this request. */
const scriptNonce = createIsomorphicFn()
  .server((): string | undefined => getGlobalStartContext()?.nonce)
  .client((): undefined => undefined)

/** Made once for each tab, and once for each request on the server. */
export function getRouter() {
  const queryClient = createQueryClient()
  const router = createTanStackRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: 'intent',
    ssr: { nonce: scriptNonce() },
  })
  setupRouterSsrQueryIntegration({ router, queryClient })

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
