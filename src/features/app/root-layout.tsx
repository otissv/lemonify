import { Outlet, getRouteApi, useRouterState } from '@tanstack/react-router'

import { AppLayout } from '@/features/app/app-layout'
import { isPublicPage } from '@/features/app/session-guard'

const rootRoute = getRouteApi('__root__')

/** The app shell for a signed-in User; the sign-in page and pages for anyone stand alone. */
export function RootLayout(): React.JSX.Element {
  const { actor } = rootRoute.useRouteContext()
  const standsAlone = useRouterState({
    select: (state) => isPublicPage(state.location.pathname),
  })
  if (actor === null || standsAlone) return <Outlet />
  return <AppLayout />
}
