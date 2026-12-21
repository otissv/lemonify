import { RiUploadLine } from '@remixicon/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Page } from '@/features/keybindings/actions'
import { LibraryFrame } from '@/features/library/library-frame'
import { LibraryPanel } from '@/features/library/library-panel'
import { LibraryScrollEnd } from '@/features/library/library-scroll-end'
import { useLibrarySources } from '@/features/library/use-library-sources'
import { useStandardLutPages } from '@/features/luts/use-standard-lut-pages'
import {
  NO_SELECTION,
  keepExisting,
  selectAll,
  selectImage,
} from '@/features/library/library-selection'
import type { SelectMode } from '@/features/library/library-selection'
import { LibraryUploads } from '@/features/library/library-uploads'
import { LutDetails } from '@/features/luts/lut-details'
import { LutGrid } from '@/features/luts/lut-grid'
import {
  LutCollectionSelect,
  LutSubcategorySelect,
  OWN_LUTS,
  OWN_VIEW,
} from '@/features/luts/lut-collection'
import type { LutView } from '@/features/luts/lut-collection'
import {
  LutPreviewPicturePicker,
  PREVIEW_SAMPLE,
  previewChoice,
  previewPictureUrl,
} from '@/features/luts/lut-preview-picture'
import {
  LutTileSourceContext,
  useLutTileSource,
} from '@/features/luts/lut-tile-source'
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

/** The LUTs page (LUT decisions 6 and 10): the User's LUTs, to import, look over and delete, and the standard LUTs to look over. */
export function LutsPage(): React.JSX.Element {
  const { luts: own, status, error, imports } = useLutStore()
  const [view, setView] = useState<LutView>(OWN_VIEW)
  const { collection } = view
  const shipped = useStandardLutPages(
    collection === OWN_LUTS ? undefined : view,
  )
  const { sources } = useLibrarySources()
  const [previewPicture, setPreviewPicture] = useState(PREVIEW_SAMPLE)
  const { source: tileSource, error: previewError } = useLutTileSource(
    previewPictureUrl(previewChoice(previewPicture, sources)),
  )
  const categories = useLutStore((state) => state.categories)
  const loadCategories = useLutStore((state) => state.loadCategories)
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
    void loadCategories()
  }, [load, loadCategories])
  const selection = useLutSelection(luts)
  const selectedIds = useMemo(() => new Set(selection.ids), [selection.ids])
  const handleFiles = useCallback(
    (files: ReadonlyArray<File>) => {
      setView(OWN_VIEW)
      void importFiles(files)
    },
    [importFiles],
  )

  return (
    <LibraryFrame
      title="LUTs"
      page={Page.Luts}
      dropLabel="LUTs"
      dropHint="Drop cube LUTs or Hald PNGs to import them"
      onFiles={handleFiles}
      panel={
        <LibraryPanel page={Page.Luts}>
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
      <div className="flex max-w-lg flex-wrap gap-4 *:min-w-48">
        <LutCollectionSelect
          categories={categories}
          value={view}
          onChange={setView}
        />
        <LutSubcategorySelect
          categories={categories}
          value={view}
          onChange={setView}
        />
        <LutPreviewPicturePicker
          sources={sources}
          value={previewPicture}
          onChange={setPreviewPicture}
        />
      </div>
      {previewError !== null && (
        <p role="alert" className="text-body-md text-destructive">
          {previewError}
        </p>
      )}
      {collection === OWN_LUTS &&
        status === LutsStatus.Ready &&
        luts.length === 0 && (
          <p role="status" className="text-body-md text-muted-foreground">
            You have no LUTs yet.
          </p>
        )}
      <LutTileSourceContext value={tileSource}>
        <LutGrid
          luts={luts}
          selectedIds={selectedIds}
          onSelect={selection.select}
          onSelectAll={selection.all}
          onClearSelection={selection.clear}
        />
      </LutTileSourceContext>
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
