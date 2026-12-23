import { useQuery } from '@tanstack/react-query'

import { Button } from '@/components/ui/button'
import { SidebarPanel } from '@/features/app/sidebar-panel'
import { Page } from '@/features/keybindings/actions'
import { useImageChoice } from '@/features/library/chosen-images'
import { IMAGE_NAMES } from '@/features/library/item-count'
import { LibraryCount } from '@/features/library/library-count'
import { LibraryDetails } from '@/features/library/library-details'
import { LibraryFrame } from '@/features/library/library-frame'
import { LibraryImages } from '@/features/library/library-images'
import { LibraryStatus } from '@/features/library/library-parts'
import {
  SearchNotices,
  SimilarHeading,
} from '@/features/library/library-search-parts'
import { LibraryToolbar } from '@/features/library/library-toolbar'
import { LibraryUploads } from '@/features/library/library-uploads'
import { useLibraryUploads } from '@/features/library/use-library-uploads'
import { useLibraryView } from '@/features/library/use-library-view'
import type { LibraryView } from '@/features/library/use-library-view'
import { ListPager } from '@/features/lists/list-pager'
import type { PagePlace } from '@/features/lists/list-pager'
import { imageQuery } from '@/features/sources/images-queries'
import { useUploadStore } from '@/store/upload-store'

/** Why no image is on screen, when the library itself is not empty. */
function emptyText({
  shown,
  loading,
  search,
  similarId,
  isFirstPage,
}: LibraryView): string | undefined {
  if (loading) {
    return search === '' || (shown?.items.length ?? 0) > 0
      ? undefined
      : 'Searching…'
  }
  if (shown === undefined || shown.items.length > 0) return undefined
  if (similarId !== undefined) return 'No other images are like it yet.'
  if (!isFirstPage) return 'There are no images on this page.'
  return search === '' ? undefined : `No images match “${search.trim()}”.`
}

function SimilarTo({
  id,
  onShowAll,
}: {
  id: string
  onShowAll: () => void
}): React.JSX.Element {
  const { data } = useQuery(imageQuery(id))
  return (
    <SimilarHeading
      fileName={data?.fileName ?? 'this image'}
      onShowAll={onShowAll}
    />
  )
}

/**
 * The library page: the User's uploaded images, a page at a time, to search,
 * sort, upload to and look after. The sidebar holds the selected images'
 * details. What is searched, sorted and on which page is kept in the page's
 * address, and so is that all of them are selected (decisions 20 and 21 of the
 * API design); any other selection is only of images on screen, so one that a
 * search hides or that was deleted elsewhere leaves it.
 */
export function LibraryPage(): React.JSX.Element {
  const view = useLibraryView()
  const { shown, similarId, isFirstPage } = view
  const choice = useImageChoice(view)
  const uploads = useUploadStore((state) => state.items)
  const clearFinishedUploads = useUploadStore((state) => state.clearFinished)
  const addUploads = useLibraryUploads()
  const images = shown?.items ?? []
  const isEmpty =
    !view.loading && shown?.total === 0 && view.search === '' && isFirstPage
  const nothing = emptyText(view)

  function handleGoTo(place: PagePlace): void {
    view.goTo(place)
  }

  function handleFirstPage(): void {
    view.goTo({})
  }

  return (
    <LibraryFrame
      title="Library"
      page={Page.Library}
      dropLabel="Library images"
      dropHint="Drop images to upload them"
      onFiles={addUploads}
      panel={
        <SidebarPanel label="Image properties">
          <LibraryDetails chosen={choice.chosen} choice={choice.version} />
        </SidebarPanel>
      }
    >
      <LibraryToolbar
        query={view.search}
        sort={view.sort}
        onQueryChange={view.setSearch}
        onSortChange={view.setSort}
        onFiles={addUploads}
      />
      <LibraryUploads items={uploads} onClearFinished={clearFinishedUploads} />
      <LibraryStatus
        error={view.error}
        empty={isEmpty && similarId === undefined}
      />
      {similarId !== undefined && (
        <SimilarTo id={similarId} onShowAll={view.showAll} />
      )}
      <SearchNotices waiting={view.waiting} notice={shown?.notice ?? null} />
      {nothing !== undefined && (
        <p role="status" className="text-body-md text-muted-foreground">
          {nothing}
        </p>
      )}
      <LibraryCount
        label="Images"
        names={IMAGE_NAMES}
        total={shown?.total ?? 0}
        selected={choice.chosen.count}
        canSelectAll={!view.loading}
        allSelected={view.allSelected}
        onSelectAll={choice.selectEvery}
        onClear={choice.narrow}
      />
      <LibraryImages
        sources={images}
        selectedIds={choice.chosenIds}
        onSelect={choice.select}
        onSelectAll={choice.selectEvery}
        onClearSelection={choice.narrow}
      />
      {shown && (
        <ListPager label="Pages of images" page={shown} onGoTo={handleGoTo} />
      )}
      {!isFirstPage && (view.error !== null || images.length === 0) && (
        <Button variant="secondary" size="sm" onClick={handleFirstPage}>
          Show the first page
        </Button>
      )}
    </LibraryFrame>
  )
}
