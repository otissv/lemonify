import type { SourceSummary } from '@/features/documents/document'
import { useListChoice } from '@/features/library/list-choice'
import type { ChosenItems, ListChoice } from '@/features/library/list-choice'
import type { LibraryView } from '@/features/library/use-library-view'
import { useLeaving } from '@/features/lists/use-leaving'
import type { ImageSort } from '@/features/sources/image-requests'
import { DELETE_IMAGES_KEY } from '@/features/sources/images-queries'

/** The images selected in the library. */
export type ChosenImages = ChosenItems<SourceSummary, ImageSort>

const NO_IMAGES: ReadonlyArray<SourceSummary> = []

/** Which images of the library page are selected. */
export function useImageChoice({
  shown,
  loading,
  search,
  sort,
  similarId,
  allSelected,
  setAllSelected,
}: LibraryView): ListChoice<SourceSummary, ImageSort> {
  return useListChoice({
    items: shown?.items ?? NO_IMAGES,
    total: shown?.total ?? 0,
    loading,
    search,
    sort,
    // The images like one all come at once, so they are named.
    canSelectAll: similarId === undefined,
    allSelected,
    setAllSelected,
    leaving: useLeaving(DELETE_IMAGES_KEY),
  })
}
