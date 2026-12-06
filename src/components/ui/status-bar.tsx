import { useId } from 'react'

import { cn } from '@/lib/utils'

interface StatusBarProps {
  /** Names the bar for assistive technology. */
  label: string
  /** The items, in order. */
  children: React.ReactNode
  className?: string
}

/**
 * A thin strip of facts along the edge of an area, such as the canvas, each
 * a label and its value. It is not a live region: its values change as the
 * pointer moves, which would be read out at every step.
 */
export function StatusBar({
  label,
  children,
  className,
}: StatusBarProps): React.JSX.Element {
  return (
    <div
      role="group"
      aria-label={label}
      data-slot="status-bar"
      className={cn(
        'flex h-7 shrink-0 items-center border-t border-border bg-sidebar px-3 text-caption text-muted-foreground',
        className,
      )}
    >
      <dl className="flex min-w-0 items-center gap-4 overflow-hidden whitespace-nowrap">
        {children}
      </dl>
    </div>
  )
}

interface StatusItemProps {
  label: string
  /** The value shown after the label. */
  children: React.ReactNode
}

/** One fact in a status bar: its label, then its value. */
export function StatusItem({
  label,
  children,
}: StatusItemProps): React.JSX.Element {
  const id = useId()
  return (
    <div className="flex items-baseline gap-1.5">
      <dt id={id}>{label}</dt>
      <dd
        aria-labelledby={id}
        className="font-mono text-foreground tabular-nums"
      >
        {children}
      </dd>
    </div>
  )
}
