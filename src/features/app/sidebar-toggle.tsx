import { RiArrowLeftSLine, RiArrowRightSLine } from '@remixicon/react'

import { Button } from '@/components/ui/button'
import { useSidebar } from '@/components/ui/sidebar'

/** An icon button that hides the sidebar, and brings it back when it is hidden, for a toolbar beside it. */
export function SidebarToggle(): React.JSX.Element {
  const { open, toggleSidebar } = useSidebar()
  const Icon = open ? RiArrowRightSLine : RiArrowLeftSLine
  const label = open ? 'Hide sidebar' : 'Show sidebar'

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      aria-expanded={open}
      title={label}
      onClick={toggleSidebar}
    >
      <Icon aria-hidden="true" className="size-5" />
    </Button>
  )
}
