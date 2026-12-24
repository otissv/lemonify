import type { QueryClient } from '@tanstack/react-query'
import {
  HeadContent,
  Scripts,
  createRootRouteWithContext,
  retainSearchParams,
} from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'

import { RootLayout } from '@/features/app/root-layout'
import { ROOT_LISTS } from '@/features/app/root-lists'
import { guardSession } from '@/features/app/session-guard'
import { signedInActor } from '@/features/auth/session-query'
import { keybindingsQuery } from '@/features/keybindings/keybindings-queries'
import { listsInAddress, namesInAddress } from '@/features/lists/list-params'

import appCss from '../styles.css?url'

export type RouterContext = { queryClient: QueryClient }

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'Lemonify',
      },
    ],
    links: [
      {
        rel: 'stylesheet',
        href: appCss,
      },
    ],
  }),
  validateSearch: listsInAddress(...ROOT_LISTS),
  search: {
    middlewares: [retainSearchParams(ROOT_LISTS.flatMap(namesInAddress))],
  },
  beforeLoad: async ({
    context: { queryClient },
    location: { pathname, search },
    preload,
  }) => {
    const actor = await signedInActor(queryClient, { pathname, preload })
    guardSession(actor, { pathname, search })
    return { actor }
  },
  staleTime: Infinity,
  loader: async ({ context: { actor, queryClient } }) => {
    if (actor !== null) await queryClient.prefetchQuery(keybindingsQuery)
  },
  shellComponent: RootDocument,
  component: RootLayout,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <TanStackDevtools
          config={{
            position: 'bottom-right',
          }}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}
