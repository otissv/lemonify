import { useId } from 'react'
import type { RemixiconComponentType } from '@remixicon/react'

import { Button } from '@/components/ui/button'

interface LayerToolbarProps {
  /** The tool buttons, in order. */
  children: React.ReactNode
}

/** The strip of layer tools down the right edge of the canvas, beside the sidebar but not part of it. */
export function LayerToolbar({
  children,
}: LayerToolbarProps): React.JSX.Element {
  return (
    <div
      role="toolbar"
      aria-label="Layer tools"
      aria-orientation="vertical"
      className="flex h-full w-12 shrink-0 flex-col items-center gap-1 border-l border-sidebar-border bg-sidebar py-2 text-sidebar-foreground"
    >
      {children}
    </div>
  )
}

/** A line across the toolbar between groups of buttons. */
export function LayerToolbarSeparator(): React.JSX.Element {
  return (
    <hr
      aria-orientation="horizontal"
      className="my-1 h-px w-6 shrink-0 border-0 bg-sidebar-border"
    />
  )
}

interface LayerToolButtonProps {
  id: string
  label: string
  Icon: RemixiconComponentType
  picked: boolean
  /** Why the tool cannot be used now; the button is greyed out and says so. */
  unusableReason: string | undefined
  /** Called with the tool's id when it is clicked and can be used. */
  onPick: (id: string) => void
}

/** One tool in the layer toolbar: an icon that is pressed while the tool is picked. */
export function LayerToolButton({
  id,
  label,
  Icon,
  picked,
  unusableReason,
  onPick,
}: LayerToolButtonProps): React.JSX.Element {
  const reasonId = useId()
  const unusable = unusableReason !== undefined

  function handleClick(): void {
    if (!unusable) onPick(id)
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        aria-pressed={picked}
        aria-disabled={unusable ? true : undefined}
        aria-describedby={unusable ? reasonId : undefined}
        title={unusable ? `${label}: ${unusableReason}` : label}
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-pressed:bg-muted aria-pressed:text-foreground"
        onClick={handleClick}
      >
        <Icon aria-hidden="true" className="size-5" />
      </Button>
      {unusable && (
        <span id={reasonId} hidden>
          {unusableReason}
        </span>
      )}
    </>
  )
}
