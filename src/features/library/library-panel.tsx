import { AppMenuBar } from '@/features/app/app-menu-bar'
import type { Page } from '@/features/keybindings/actions'
import { FloatingPanel } from '@/features/tools/floating-panel'

/**
 * The floating panel of a page of the User's items: the application menu,
 * then the details of what is selected. On a page narrower than 32rem it
 * would cover the grid, so there it sits under it instead of floating.
 */
export function LibraryPanel({
  page,
  children,
}: {
  page: Page.Library | Page.Luts
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <FloatingPanel
      label="Details"
      className="w-80 @max-[32rem]:static @max-[32rem]:m-2 @max-[32rem]:max-h-[45%] @max-[32rem]:w-auto @max-[32rem]:shrink-0"
      menu={<AppMenuBar page={page} />}
    >
      {children}
    </FloatingPanel>
  )
}
