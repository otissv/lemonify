import { Button } from '@/components/ui/button'
import { imagesText } from '@/features/library/image-count'

interface LibraryCountProps {
  /** How many images there are in all, on every page. */
  total: number
  /** How many of them are selected. */
  selected: number
  /** Whether there may be more than are known yet, so all of them cannot be selected. */
  loading: boolean
  allSelected: boolean
  onSelectAll: () => void
  onClear: () => void
}

/** How many images there are and are selected, on every page, and the way to select them all. */
export function LibraryCount({
  total,
  selected,
  loading,
  allSelected,
  onSelectAll,
  onClear,
}: LibraryCountProps): React.JSX.Element | null {
  if (total === 0) return null
  const text =
    selected > 1
      ? `${selected.toLocaleString('en')} of ${imagesText(total)} selected`
      : imagesText(total)
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p
        role="status"
        aria-label="Images"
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
        !loading && (
          <Button variant="ghost" size="xs" onClick={onSelectAll}>
            Select all {total.toLocaleString('en')}
          </Button>
        )
      )}
    </div>
  )
}
