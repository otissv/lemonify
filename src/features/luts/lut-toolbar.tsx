import type { RemixiconComponentType } from '@remixicon/react'

import { Button } from '@/components/ui/button'

/** A bar of icon buttons, each named by its title, across the top of a page from edge to edge. */
export function LutToolbar({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div
      role="toolbar"
      aria-label={label}
      className="flex w-full shrink-0 items-center border-b bg-card [&>button]:border-r"
    >
      {children}
    </div>
  )
}

interface LutToolbarButtonProps {
  label: string
  icon: RemixiconComponentType
  onClick: () => void
}

/** One button of a toolbar: its icon, with its name as the title. */
export function LutToolbarButton({
  label,
  icon: Icon,
  onClick,
}: LutToolbarButtonProps): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      className="size-9 rounded-none border-border text-muted-foreground hover:text-foreground"
      onClick={onClick}
    >
      <Icon aria-hidden="true" />
    </Button>
  )
}
