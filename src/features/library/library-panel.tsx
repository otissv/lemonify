import { AppMenuBar } from '@/features/app/app-menu-bar'
import type { SourceSummary } from '@/features/documents/document'
import { Page } from '@/features/keybindings/actions'
import { LibraryDetails } from '@/features/library/library-details'
import { FloatingPanel } from '@/features/tools/floating-panel'

interface LibraryPanelProps {
  selected: ReadonlyArray<SourceSummary>
  /** Changes each time the person chooses images (see `LibraryDetails`). */
  choice: number
  onClearSelection: () => void
}

/**
 * The library page's floating panel: the application menu, then the selected
 * images' details. On a page narrower than 32rem it would cover the images,
 * so there it sits under them instead of floating.
 */
export function LibraryPanel({
  selected,
  choice,
  onClearSelection,
}: LibraryPanelProps): React.JSX.Element {
  return (
    <FloatingPanel
      label="Details"
      className="w-80 @max-[32rem]:static @max-[32rem]:m-2 @max-[32rem]:max-h-[45%] @max-[32rem]:w-auto @max-[32rem]:shrink-0"
      menu={<AppMenuBar page={Page.Library} />}
    >
      <LibraryDetails
        selected={selected}
        choice={choice}
        onClearSelection={onClearSelection}
      />
    </FloatingPanel>
  )
}
