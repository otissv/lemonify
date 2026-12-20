import { Checkbox } from '@/components/ui/checkbox'
import {
  useGridKeys,
  useSelectHandlers,
} from '@/features/library/library-images'
import {
  LibraryGrid,
  LibraryTile,
  LIBRARY_TILE_COLUMNS,
} from '@/features/library/library-parts'
import type { SelectMode } from '@/features/library/library-selection'
import type { LutSummary } from '@/features/luts/lut.schema'
import { lutPreviewUrl } from '@/features/luts/lut-url'
import { cn } from '@/lib/utils'

/** "3D · 33": the kind of LUT and the size of its grid. */
export function lutShape({ dimension, size }: LutSummary): string {
  return `${dimension}D · ${size}`
}

interface LutTileProps {
  lut: LutSummary
  selected: boolean
  onSelect: (id: string, mode: SelectMode) => void
}

function LutTile({ lut, selected, onSelect }: LutTileProps): React.JSX.Element {
  const { handleCheckedChange, handleActivate, handleKeyDown, handleKeyUp } =
    useSelectHandlers(lut.id, onSelect)
  const label = `Select ${lut.name}`

  return (
    <LibraryTile>
      <Checkbox
        aria-label={label}
        checked={selected}
        className="absolute top-2 left-2 bg-background/90"
        onCheckedChange={handleCheckedChange}
      />
      <button
        type="button"
        aria-label={label}
        aria-pressed={selected}
        title={lut.name}
        className={cn(
          'flex min-w-0 flex-col items-start gap-1 overflow-hidden rounded-md border-2 pb-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
          selected
            ? 'border-primary'
            : 'border-border hover:border-foreground/40',
        )}
        onClick={handleActivate}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
      >
        <img
          src={lutPreviewUrl(lut.id)}
          alt=""
          loading="lazy"
          className="aspect-square w-full bg-muted object-cover"
        />
        <span className="w-full truncate px-3 text-body-md">{lut.name}</span>
        <span className="px-3 text-caption text-muted-foreground">
          {lutShape(lut)}
        </span>
      </button>
    </LibraryTile>
  )
}

interface LutGridProps {
  luts: ReadonlyArray<LutSummary>
  selectedIds: ReadonlySet<string>
  onSelect: (id: string, mode: SelectMode) => void
  onSelectAll: () => void
  onClearSelection: () => void
}

/** The library's LUTs, selected as the images are, by pointer and keyboard. */
export function LutGrid({
  luts,
  selectedIds,
  onSelect,
  onSelectAll,
  onClearSelection,
}: LutGridProps): React.JSX.Element {
  const handleKeyDown = useGridKeys(
    selectedIds.size > 0,
    onSelectAll,
    onClearSelection,
  )
  return (
    <LibraryGrid
      label="LUTs"
      className={LIBRARY_TILE_COLUMNS}
      onKeyDown={handleKeyDown}
    >
      {luts.map((lut) => (
        <LutTile
          key={lut.id}
          lut={lut}
          selected={selectedIds.has(lut.id)}
          onSelect={onSelect}
        />
      ))}
    </LibraryGrid>
  )
}
