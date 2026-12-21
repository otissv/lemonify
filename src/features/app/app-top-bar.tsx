import { useRouterState } from '@tanstack/react-router'

import { AppMenuBar } from '@/features/app/app-menu-bar'
import { menuPageOf } from '@/features/app/menu-page'

/** The bar across the top of every page, holding the application's menu for the page shown. */
export function AppTopBar(): React.JSX.Element {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  const menu = menuPageOf(pathname)
  return (
    <header className="flex h-(--top-bar-height) shrink-0 items-center border-b bg-background px-1">
      <AppMenuBar menu={menu} />
    </header>
  )
}
