import { useCallback } from 'react'

import { Checkbox } from '@/components/ui/checkbox'
import type { SourceSummary } from '@/features/documents/document'
import {
  LibraryCaption,
  LibraryGrid,
  LibraryPicture,
  LibraryTile,
} from '@/features/library/library-parts'
import { SelectMode } from '@/features/library/library-selection'

const ACTIVATION_KEYS: ReadonlySet<string> = new Set(['Enter', ' '])

/** How a click on a picture changes the selection: Shift selects a run, Ctrl or Cmd adds or takes out one. */
export function selectModeOf(
  event: React.MouseEvent | React.KeyboardEvent,
): SelectMode {
  if (event.shiftKey) return SelectMode.Range
  if (event.ctrlKey || event.metaKey) return SelectMode.Toggle
  return SelectMode.Only
}

/** The selection Enter or Space makes with Shift, Ctrl or Cmd held; a plain press is the button's own click. */
function keyboardSelectMode(
  event: React.KeyboardEvent,
): SelectMode | undefined {
  if (!ACTIVATION_KEYS.has(event.key)) return undefined
  const mode = selectModeOf(event)
  return mode === SelectMode.Only ? undefined : mode
}

function isSelectAll(event: React.KeyboardEvent): boolean {
  return (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a'
}

/** What the checkbox and the button of one tile do to the selection, by pointer and keyboard. */
export function useSelectHandlers(
  id: string,
  onSelect: (id: string, mode: SelectMode) => void,
) {
  const handleCheckedChange = useCallback(() => {
    onSelect(id, SelectMode.Toggle)
  }, [id, onSelect])
  const handleActivate = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      onSelect(id, selectModeOf(event))
    },
    [id, onSelect],
  )
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      const mode = keyboardSelectMode(event)
      if (mode === undefined) return
      event.preventDefault()
      onSelect(id, mode)
    },
    [id, onSelect],
  )
  const handleKeyUp = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (keyboardSelectMode(event) !== undefined) event.preventDefault()
    },
    [],
  )
  return { handleCheckedChange, handleActivate, handleKeyDown, handleKeyUp }
}

/** Ctrl+A or Cmd+A in a grid selects everything shown, and Escape nothing. */
export function useGridKeys(
  hasSelection: boolean,
  onSelectAll: () => void,
  onClearSelection: () => void,
) {
  return useCallback(
    (event: React.KeyboardEvent<HTMLUListElement>) => {
      if (isSelectAll(event)) {
        event.preventDefault()
        onSelectAll()
        return
      }
      if (event.key !== 'Escape' || !hasSelection) return
      event.preventDefault()
      onClearSelection()
    },
    [hasSelection, onSelectAll, onClearSelection],
  )
}

interface LibraryImageProps {
  source: SourceSummary
  selected: boolean
  onSelect: (id: string, mode: SelectMode) => void
}

function LibraryImage({
  source,
  selected,
  onSelect,
}: LibraryImageProps): React.JSX.Element {
  const { id } = source
  const label = `Select ${source.fileName}`
  const { handleCheckedChange, handleActivate, handleKeyDown, handleKeyUp } =
    useSelectHandlers(id, onSelect)

  return (
    <LibraryTile>
      <Checkbox
        aria-label={label}
        checked={selected}
        className="absolute top-2 left-2 bg-background/90"
        onCheckedChange={handleCheckedChange}
      />
      <LibraryPicture
        source={source}
        label={label}
        pressed={selected}
        onActivate={handleActivate}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
      />
      <LibraryCaption source={source} />
    </LibraryTile>
  )
}

interface LibraryImagesProps {
  sources: ReadonlyArray<SourceSummary>
  selectedIds: ReadonlySet<string>
  onSelect: (id: string, mode: SelectMode) => void
  /** Ctrl+A or Cmd+A in the grid: every image shown. */
  onSelectAll: () => void
  /** Escape in the grid. */
  onClearSelection: () => void
}

/**
 * The library page's grid: each image with a checkbox to add it to the
 * selection, and a picture that selects it. With the keyboard, Enter or Space
 * selects the focused image, with Shift a run and with Ctrl or Cmd one more;
 * Ctrl+A or Cmd+A selects every image shown and Escape none.
 */
export function LibraryImages({
  sources,
  selectedIds,
  onSelect,
  onSelectAll,
  onClearSelection,
}: LibraryImagesProps): React.JSX.Element {
  const handleKeyDown = useGridKeys(
    selectedIds.size > 0,
    onSelectAll,
    onClearSelection,
  )

  return (
    <LibraryGrid
      label="Images"
      className="grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]"
      onKeyDown={handleKeyDown}
    >
      {sources.map((source) => (
        <LibraryImage
          key={source.id}
          source={source}
          selected={selectedIds.has(source.id)}
          onSelect={onSelect}
        />
      ))}
    </LibraryGrid>
  )
}
