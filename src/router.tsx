import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import {
  createIsomorphicFn,
  getGlobalStartContext,
} from '@tanstack/react-start'
import { routeTree } from './routeTree.gen'

/** The nonce the security headers middleware made for this request. */
const scriptNonce = createIsomorphicFn()
  .server((): string | undefined => getGlobalStartContext()?.nonce)
  .client((): undefined => undefined)

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    ssr: { nonce: scriptNonce() },
  })

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
