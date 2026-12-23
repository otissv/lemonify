import { Button } from '@/components/ui/button'
import { countText } from '@/features/library/item-count'
import type { ItemNames } from '@/features/library/item-count'

interface LibraryCountProps {
  /** Names the count for assistive technology. */
  label: string
  names: ItemNames
  /** How many there are in all, on every page. */
  total: number
  /** How many of them are selected. */
  selected: number
  /** Whether all of them can be selected; not while there may be more than are known yet. */
  canSelectAll: boolean
  allSelected: boolean
  onSelectAll: () => void
  onClear: () => void
}

/** How many items a list has and are selected, on every page, and the way to select them all. */
export function LibraryCount({
  label,
  names,
  total,
  selected,
  canSelectAll,
  allSelected,
  onSelectAll,
  onClear,
}: LibraryCountProps): React.JSX.Element | null {
  if (total === 0) return null
  const text =
    selected > 1
      ? `${selected.toLocaleString('en')} of ${countText(total, names)} selected`
      : countText(total, names)
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p
        role="status"
        aria-label={label}
        className="text-body-md text-muted-foreground"
      >
        {text}
      </p>
      {allSelected ? (
        <Button variant="ghost" size="xs" onClick={onClear}>
          Clear selection
        </Button>
      ) : (
        total > 1 &&
        canSelectAll && (
          <Button variant="ghost" size="xs" onClick={onSelectAll}>
            Select all {total.toLocaleString('en')}
          </Button>
        )
      )}
    </div>
  )
}
