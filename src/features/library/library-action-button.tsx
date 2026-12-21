import type { RemixiconComponentType } from '@remixicon/react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface LibraryActionButtonProps
  extends Omit<React.ComponentProps<typeof Button>, 'children' | 'title'> {
  label: string
  icon: RemixiconComponentType
  destructive?: boolean
}

/** One button of the actions bar: its icon, named by its title. */
export function LibraryActionButton({
  label,
  icon: Icon,
  destructive = false,
  className,
  ...props
}: LibraryActionButtonProps): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      className={cn(
        'size-9',
        destructive
          ? 'text-destructive hover:text-destructive'
          : 'text-muted-foreground hover:text-foreground',
        className,
      )}
      {...props}
    >
      <Icon aria-hidden="true" />
    </Button>
  )
}

/** The bar of action buttons at the bottom of a sidebar panel. */
export function LibraryActionBar({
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
      className="flex shrink-0 items-center gap-1 border-t px-2 py-1"
    >
      {children}
    </div>
  )
}
