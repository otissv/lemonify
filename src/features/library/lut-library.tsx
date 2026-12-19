import { RiUploadLine } from '@remixicon/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { LibraryFrame, LibraryTab } from '@/features/library/library-frame'
import { LibraryPanel } from '@/features/library/library-panel'
import { LibraryScrollEnd } from '@/features/library/library-scroll-end'
import { useStandardLutPages } from '@/features/library/use-standard-lut-pages'
import {
  NO_SELECTION,
  keepExisting,
  selectAll,
  selectImage,
} from '@/features/library/library-selection'
import type { SelectMode } from '@/features/library/library-selection'
import { LibraryUploads } from '@/features/library/library-uploads'
import { LutDetails } from '@/features/library/lut-details'
import { LutGrid } from '@/features/library/lut-grid'
import { LutCollectionSelect, OWN_LUTS } from '@/features/luts/lut-collection'
import type { LutCollection } from '@/features/luts/lut-collection'
import type { LutSummary } from '@/features/luts/lut.schema'
import { LutsStatus, useLutStore } from '@/store/lut-store'

const IMPORT_LABEL = 'Import LUTs…'
const ACCEPTED = '.cube,.png'

function LutImportButton({
  onFiles,
}: {
  onFiles: (files: ReadonlyArray<File>) => void
}): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null)

  function handleFiles(event: React.ChangeEvent<HTMLInputElement>): void {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    if (files.length > 0) onFiles(files)
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept={ACCEPTED}
        multiple
        hidden
        aria-label={`${IMPORT_LABEL} file`}
        onChange={handleFiles}
      />
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        onClick={() => input.current?.click()}
      >
        <RiUploadLine aria-hidden="true" />
        {IMPORT_LABEL}
      </Button>
    </>
  )
}

/** The LUTs shown in the order selected. */
function selectedLuts(
  luts: ReadonlyArray<LutSummary>,
  ids: ReadonlyArray<string>,
): LutSummary[] {
  const selected: LutSummary[] = []
  for (const id of ids) {
    const found = luts.find((lut) => lut.id === id)
    if (found !== undefined) selected.push(found)
  }
  return selected
}

/** The selection over the LUTs shown; a LUT deleted here or elsewhere leaves it. */
function useLutSelection(luts: ReadonlyArray<LutSummary>) {
  const [selection, setSelection] = useState(NO_SELECTION)
  const shownIds = useMemo(() => luts.map(({ id }) => id), [luts])
  useEffect(() => {
    setSelection((current) => keepExisting(current, shownIds))
  }, [shownIds])
  const select = useCallback(
    (id: string, mode: SelectMode) => {
      setSelection((current) => selectImage(current, shownIds, id, mode))
    },
    [shownIds],
  )
  const all = useCallback(() => {
    setSelection((current) => selectAll(current, shownIds))
  }, [shownIds])
  const clear = useCallback(() => setSelection(NO_SELECTION), [])
  return { ids: selection.ids, select, all, clear }
}

/** The library page's LUTs tab (LUT decision 6): the User's LUTs, to import, look over and delete, and the standard LUTs to look over. */
export function LutLibrary(): React.JSX.Element {
  const { luts: own, status, error, imports } = useLutStore()
  const [collection, setCollection] = useState<LutCollection>(OWN_LUTS)
  const shipped = useStandardLutPages(
    collection === OWN_LUTS ? undefined : collection,
  )
  const luts = collection === OWN_LUTS ? own : shipped.luts
  const handleScrollEnd = useCallback(
    () => void shipped.loadMore(),
    [shipped.loadMore],
  )
  const load = useLutStore((state) => state.load)
  const importFiles = useLutStore((state) => state.importFiles)
  const clearImports = useLutStore((state) => state.clearFinishedImports)
  useEffect(() => {
    void load()
  }, [load])
  const selection = useLutSelection(luts)
  const selectedIds = useMemo(() => new Set(selection.ids), [selection.ids])
  const handleFiles = useCallback(
    (files: ReadonlyArray<File>) => {
      setCollection(OWN_LUTS)
      void importFiles(files)
    },
    [importFiles],
  )

  return (
    <LibraryFrame
      tab={LibraryTab.Luts}
      dropLabel="Library LUTs"
      dropHint="Drop cube LUTs or Hald PNGs to import them"
      onFiles={handleFiles}
      panel={
        <LibraryPanel>
          <LutDetails
            selected={selectedLuts(luts, selection.ids)}
            onClearSelection={selection.clear}
          />
        </LibraryPanel>
      }
    >
      <LutImportButton onFiles={handleFiles} />
      <LibraryUploads items={imports} onClearFinished={clearImports} />
      {error !== null && (
        <p role="alert" className="text-body-md text-destructive">
          {error}
        </p>
      )}
      <div className="max-w-64">
        <LutCollectionSelect value={collection} onChange={setCollection} />
      </div>
      {collection === OWN_LUTS &&
        status === LutsStatus.Ready &&
        luts.length === 0 && (
          <p role="status" className="text-body-md text-muted-foreground">
            You have no LUTs yet.
          </p>
        )}
      <LutGrid
        luts={luts}
        selectedIds={selectedIds}
        onSelect={selection.select}
        onSelectAll={selection.all}
        onClearSelection={selection.clear}
      />
      {shipped.hasMore && (
        <LibraryScrollEnd onReach={handleScrollEnd}>
          Loading LUTs…
        </LibraryScrollEnd>
      )}
      {shipped.error !== null && (
        <div role="alert" className="flex items-center gap-2">
          <p className="text-body-md text-destructive">{shipped.error}</p>
          <Button variant="secondary" size="sm" onClick={handleScrollEnd}>
            Try again
          </Button>
        </div>
      )}
    </LibraryFrame>
  )
}
