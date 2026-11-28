import { cn } from '@/lib/utils'

const STEPS: Readonly<Record<string, (index: number, last: number) => number>> =
  {
    ArrowLeft: (index) => Math.max(index - 1, 0),
    ArrowRight: (index, last) => Math.min(index + 1, last),
    Home: () => 0,
    End: (_index, last) => last,
  }

/** Moves focus between the strip's items with the arrow keys, Home and End. */
function handleStripKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
  const step = STEPS[event.key]
  if (step === undefined) return
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]'),
  )
  const { target } = event
  if (!(target instanceof HTMLElement)) return
  const index = items.indexOf(target)
  if (index === -1) return
  event.preventDefault()
  items[step(index, items.length - 1)]?.focus()
}

interface FilmstripProps {
  /** What the strip holds, for assistive technology. */
  label: string
  className?: string
  children: React.ReactNode
}

/**
 * A row of pictures to pick one from, scrolled sideways when they do not fit.
 * Tab reaches the selected item; the arrow keys, Home and End move between
 * items, and Enter, Space or a click selects one.
 */
export function Filmstrip({
  label,
  className,
  children,
}: FilmstripProps): React.JSX.Element {
  return (
    <div
      role="listbox"
      aria-label={label}
      aria-orientation="horizontal"
      tabIndex={-1}
      onKeyDown={handleStripKeyDown}
      className={cn('flex gap-2 overflow-x-auto p-2', className)}
    >
      {children}
    </div>
  )
}

interface FilmstripItemProps {
  /** What `onSelect` is given when the item is chosen. */
  value: string
  /** The item's name, shown under its picture. */
  label: string
  imageUrl: string
  selected: boolean
  onSelect: (value: string) => void
}

/** One picture of a `Filmstrip`, with its name under it. */
export function FilmstripItem({
  value,
  label,
  imageUrl,
  selected,
  onSelect,
}: FilmstripItemProps): React.JSX.Element {
  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    onSelect(value)
  }

  return (
    <div
      role="option"
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      onClick={() => onSelect(value)}
      onKeyDown={handleKeyDown}
      title={label}
      className={cn(
        'flex w-20 shrink-0 cursor-pointer flex-col gap-1 rounded-md border-2 p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected ? 'border-primary' : 'border-transparent hover:border-border',
      )}
    >
      <img
        src={imageUrl}
        alt=""
        className="aspect-square w-full rounded-sm bg-muted object-cover"
      />
      <span className="truncate text-caption">{label}</span>
    </div>
  )
}
