import { useCallback, useEffect, useMemo, useState } from 'react'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { SourceSummary } from '@/features/documents/document'
import { Page } from '@/features/keybindings/actions'
import { KeyBindings } from '@/features/keybindings/key-bindings'
import { LibraryDropZone } from '@/features/library/library-drop-zone'
import { LibraryImages } from '@/features/library/library-images'
import { LibraryPanel } from '@/features/library/library-panel'
import { LibraryStatus } from '@/features/library/library-parts'
import {
  NO_SELECTION,
  keepExisting,
  selectAll,
  selectImage,
} from '@/features/library/library-selection'
import type { SelectMode } from '@/features/library/library-selection'
import { LibraryToolbar } from '@/features/library/library-toolbar'
import { LibraryUploads } from '@/features/library/library-uploads'
import { shownSources } from '@/features/library/library-view'
import { useLibraryQuery } from '@/features/library/use-library-query'
import { useLibrarySources } from '@/features/library/use-library-sources'
import { useUiStore } from '@/store/ui-store'
import { useUploadStore } from '@/store/upload-store'

/** The kinds of item the library holds, one tab each. Documents are to join later. */
enum LibraryTab {
  Images = 'images',
}

function idsOf(sources: ReadonlyArray<SourceSummary>): string[] {
  const ids: string[] = []
  for (const { id } of sources) ids.push(id)
  return ids
}

/** The selected images, in the order they were selected in. */
function selectedSources(
  sources: ReadonlyArray<SourceSummary>,
  ids: ReadonlyArray<string>,
): SourceSummary[] {
  const selected: SourceSummary[] = []
  for (const id of ids) {
    const found = sources.find((source) => source.id === id)
    if (found !== undefined) selected.push(found)
  }
  return selected
}

/**
 * The library page: the User's uploaded images, to search, sort, upload to
 * and look after. Its floating panel holds the menu and the selected images'
 * details. What is selected, searched and sorted is screen-only: the search is
 * kept in the page address, the sort in this browser, and the selection
 * nowhere (UI persistence decisions 1 to 3). Only images
 * shown can be selected, so a search lets go of the ones it hides, and an
 * image deleted elsewhere goes from the selection with the list.
 */
export function LibraryPage(): React.JSX.Element {
  const { sources, error, empty } = useLibrarySources()
  const uploads = useUploadStore((state) => state.items)
  const addUploads = useUploadStore((state) => state.add)
  const clearFinishedUploads = useUploadStore((state) => state.clearFinished)
  const [query, handleQueryChange] = useLibraryQuery()
  const sort = useUiStore((state) => state.librarySort)
  const setSort = useUiStore((state) => state.setLibrarySort)
  const [selection, setSelection] = useState(NO_SELECTION)
  /** Raised each time the person chooses images, so what the last action said goes; a selection that only shrinks keeps it. */
  const [choice, setChoice] = useState(0)
  const shown = useMemo(
    () => shownSources(sources, query, sort),
    [sources, query, sort],
  )
  const shownIds = useMemo(() => idsOf(shown), [shown])
  const selected = useMemo(
    () => selectedSources(sources, selection.ids),
    [sources, selection.ids],
  )
  const selectedIds = useMemo(() => new Set(selection.ids), [selection.ids])

  useEffect(() => {
    setSelection((current) => keepExisting(current, shownIds))
  }, [shownIds])

  const handleSelect = useCallback(
    (id: string, mode: SelectMode) => {
      setSelection((current) => selectImage(current, shownIds, id, mode))
      setChoice((current) => current + 1)
    },
    [shownIds],
  )
  const handleSelectAll = useCallback(() => {
    setSelection((current) => selectAll(current, shownIds))
    setChoice((current) => current + 1)
  }, [shownIds])
  const handleClearSelection = useCallback(() => {
    setSelection(NO_SELECTION)
    setChoice((current) => current + 1)
  }, [])

  return (
    <div className="@container relative flex size-full flex-col">
      <KeyBindings page={Page.Library} />
      <LibraryDropZone
        label="Library images"
        onFiles={addUploads}
        className="min-h-0 w-full flex-1 overflow-y-auto"
      >
        <div className="flex flex-col gap-6 px-6 py-8 @min-[32rem]:pr-88">
          <h1 className="text-display-md font-light text-muted-foreground">
            Library
          </h1>
          <Tabs value={LibraryTab.Images} className="gap-4">
            <TabsList>
              <TabsTrigger value={LibraryTab.Images}>Images</TabsTrigger>
            </TabsList>
            <TabsContent
              value={LibraryTab.Images}
              className="flex flex-col gap-4"
            >
              <LibraryToolbar
                query={query}
                sort={sort}
                onQueryChange={handleQueryChange}
                onSortChange={setSort}
                onFiles={addUploads}
              />
              <LibraryUploads
                items={uploads}
                onClearFinished={clearFinishedUploads}
              />
              <LibraryStatus error={error} empty={empty} />
              {sources.length > 0 && shown.length === 0 && (
                <p role="status" className="text-body-md text-muted-foreground">
                  No images match “{query.trim()}”.
                </p>
              )}
              <LibraryImages
                sources={shown}
                selectedIds={selectedIds}
                onSelect={handleSelect}
                onSelectAll={handleSelectAll}
                onClearSelection={handleClearSelection}
              />
            </TabsContent>
          </Tabs>
        </div>
      </LibraryDropZone>
      <LibraryPanel
        selected={selected}
        choice={choice}
        onClearSelection={handleClearSelection}
      />
    </div>
  )
}
