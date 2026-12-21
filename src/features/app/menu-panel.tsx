import { AppMenuBar } from '@/features/app/app-menu-bar'
import type { Page } from '@/features/keybindings/actions'
import { FloatingPanel } from '@/features/tools/floating-panel'

/** The floating panel of a page with no document: just the application menu, for the kind of page it is on. */
export function MenuPanel({
  page,
}: {
  page?: Page.Home | Page.Library | Page.Luts
}): React.JSX.Element {
  return (
    <FloatingPanel
      label="Menu"
      className="w-80"
      menu={<AppMenuBar page={page} />}
    />
  )
}
