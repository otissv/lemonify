import { QueryClientProvider } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import { createQueryClient } from '@/features/app/query-client'

/** What `renderHook` needs for a hook that reads or changes server data. */
export function queryWrapper(client: QueryClient = createQueryClient()): {
  client: QueryClient
  wrapper: (props: { children: React.ReactNode }) => React.JSX.Element
} {
  function wrapper({
    children,
  }: {
    children: React.ReactNode
  }): React.JSX.Element {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
  }
  return { client, wrapper }
}

/** A refusal by the server, which is not tried twice. */
export function refusal(message: string): Error {
  return Object.assign(new Error(message), { status: 400 })
}
