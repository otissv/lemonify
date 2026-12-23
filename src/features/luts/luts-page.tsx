import { RiUploadLine } from '@remixicon/react'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { SidebarPanel } from '@/features/app/sidebar-panel'
import { Page } from '@/features/keybindings/actions'
import { KeyBindings } from '@/features/keybindings/key-bindings'
import { LUT_NAMES } from '@/features/library/item-count'
import {
  LibraryActionBar,
  LibraryActionButton,
} from '@/features/library/library-action-button'
import { LibraryCount } from '@/features/library/library-count'
import { LibraryDropZone } from '@/features/library/library-drop-zone'
import { LibraryUploads } from '@/features/library/library-uploads'
import { ListPager } from '@/features/lists/list-pager'
import { ListSearch } from '@/features/lists/list-search'
import { ListSort } from '@/features/lists/list-sort'
import { OWN_VIEW } from '@/features/luts/lut-collection'
import { LutCollectionNav } from '@/features/luts/lut-collection-nav'
import { LutDetails } from '@/features/luts/lut-details'
import { LutGrid } from '@/features/luts/lut-grid'
import { lutSortNames } from '@/features/luts/lut-list'
import {
  LutPreviewPicturePicker,
  PREVIEW_SAMPLE,
  previewPictureUrl,
  usePreviewImage,
} from '@/features/luts/lut-preview-picture'
import {
  LutTileSourceContext,
  useLutTileSource,
} from '@/features/luts/lut-tile-source'
import { lutCategoriesQuery } from '@/features/luts/luts-queries'
import type { LutCategory } from '@/features/luts/standard-catalogue'
import { useLutChoice } from '@/features/luts/use-lut-choice'
import { useLutImports } from '@/features/luts/use-lut-imports'
import { useLutsView } from '@/features/luts/use-luts-view'
import type { LutsView } from '@/features/luts/use-luts-view'
import { useLutImportStore } from '@/store/upload-store'

const IMPORT_LABEL = 'Import LUTs…'
const ACCEPTED = '.cube,.png'
const NO_CATEGORIES: ReadonlyArray<LutCategory> = []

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
      <LibraryActionButton
        label={IMPORT_LABEL}
        icon={RiUploadLine}
        onClick={() => input.current?.click()}
      />
    </>
  )
}

/** Why no LUT is on screen. */
function emptyText({
  shown,
  loading,
  isOwn,
  isFirstPage,
  search,
}: LutsView): string | undefined {
  if (loading || shown === undefined || shown.items.length > 0) return undefined
  if (!isFirstPage) return 'There are no LUTs on this page.'
  if (search.trim() !== '') return `No LUTs match “${search.trim()}”.`
  return isOwn ? 'You have no LUTs yet.' : 'There are no LUTs here.'
}

/**
 * The LUTs page (LUT decisions 6 and 10): the User's LUTs, to import, look
 * over and delete, and the standard LUTs to look over, a page at a time. Which
 * LUTs, their search, order and page are kept in the page's address, and so is
 * that all of the User's own are selected (decisions 20 and 21 of the API
 * design).
 */
export function LutsPage(): React.JSX.Element {
  const view = useLutsView()
  const { shown, isFirstPage, setView } = view
  const choice = useLutChoice(view)
  const { data: categories = NO_CATEGORIES } = useQuery(lutCategoriesQuery)
  const [previewPicture, setPreviewPicture] = useState(PREVIEW_SAMPLE)
  const previewImage = usePreviewImage(previewPicture)
  const { source: tileSource, error: previewError } = useLutTileSource(
    previewPictureUrl(previewImage),
  )
  const imports = useLutImportStore((state) => state.items)
  const clearImports = useLutImportStore((state) => state.clearFinished)
  const importFiles = useLutImports()
  const luts = shown?.items ?? []
  const nothing = emptyText(view)
  const isBare = nothing !== undefined && isFirstPage && view.search === ''
  const handleFiles = useCallback(
    (files: ReadonlyArray<File>) => {
      setView(OWN_VIEW)
      importFiles(files)
    },
    [importFiles, setView],
  )

  function handleFirstPage(): void {
    view.goTo({})
  }

  return (
    <div className="@container relative flex size-full flex-col">
      <KeyBindings page={Page.Luts} />
      <SidebarPanel label="LUT properties">
        <LutDetails key={choice.version} chosen={choice.chosen} />
        <LibraryActionBar label="LUT actions">
          <LutImportButton onFiles={handleFiles} />
          <LutPreviewPicturePicker
            image={previewImage}
            onChange={setPreviewPicture}
          />
        </LibraryActionBar>
      </SidebarPanel>
      <div className="flex min-h-0 flex-1">
        <aside className="w-56 shrink-0 overflow-y-auto border-r px-2 py-4">
          <LutCollectionNav
            categories={categories}
            value={view.view}
            onChange={setView}
          />
        </aside>
        <LibraryDropZone
          label="LUTs"
          hint="Drop cube LUTs or Hald PNGs to import them"
          onFiles={handleFiles}
          className="min-h-0 min-w-0 flex-1 overflow-y-auto"
        >
          <div className="flex flex-col gap-4 px-6 py-6">
            {!isBare && (
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-48 flex-1">
                  <ListSearch
                    label="Search LUTs"
                    value={view.search}
                    onSearch={view.setSearch}
                  />
                </div>
                <div className="w-40">
                  <ListSort
                    label="Sort LUTs"
                    value={view.sort}
                    names={lutSortNames(view.view)}
                    onSort={view.setSort}
                  />
                </div>
              </div>
            )}
            <LibraryUploads items={imports} onClearFinished={clearImports} />
            {view.error !== null && (
              <p role="alert" className="text-body-md text-destructive">
                {view.error}
              </p>
            )}
            {previewError !== null && (
              <p role="alert" className="text-body-md text-destructive">
                {previewError}
              </p>
            )}
            {nothing !== undefined && (
              <p role="status" className="text-body-md text-muted-foreground">
                {nothing}
              </p>
            )}
            <LibraryCount
              label="LUT count"
              names={LUT_NAMES}
              total={shown?.total ?? 0}
              selected={choice.chosen.count}
              canSelectAll={view.isOwn && !view.loading}
              allSelected={view.isOwn && view.allSelected}
              onSelectAll={choice.selectEvery}
              onClear={choice.narrow}
            />
            <LutTileSourceContext value={tileSource}>
              <LutGrid
                luts={luts}
                selectedIds={choice.chosenIds}
                onSelect={choice.select}
                onSelectAll={choice.selectEvery}
                onClearSelection={choice.narrow}
              />
            </LutTileSourceContext>
            {shown && (
              <ListPager
                label="Pages of LUTs"
                page={shown}
                onGoTo={view.goTo}
              />
            )}
            {!isFirstPage && (view.error !== null || luts.length === 0) && (
              <Button variant="secondary" size="sm" onClick={handleFirstPage}>
                Show the first page
              </Button>
            )}
          </div>
        </LibraryDropZone>
      </div>
    </div>
  )
}
