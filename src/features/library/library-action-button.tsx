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
