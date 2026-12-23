import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { usePlaceInList } from '@/features/create-from/use-item-choices'
import type { SourceSummary } from '@/features/documents/document'
import {
  LibraryCaption,
  LibraryGrid,
  LibraryPicture,
  LibraryStatus,
  LibraryTile,
} from '@/features/library/library-parts'
import { ListPager } from '@/features/lists/list-pager'
import { ListSearch } from '@/features/lists/list-search'
import {
  deleteImagesOptions,
  imagesQuery,
} from '@/features/sources/images-queries'
import { imagesAskOf } from '@/features/sources/images-ask'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'Your images could not be loaded.'
const DELETE_FAILED = 'The image could not be deleted.'

interface ImageLibraryProps {
  /** Called with the image the person clicked. */
  onChoose: (source: SourceSummary) => void
}

/**
 * The images the person has uploaded, as thumbnails to choose from, newest
 * first and a page at a time, with a search, as the library dialog shows
 * them. An image that nothing uses can be deleted. What choosing an image does
 * is up to the caller: open it, insert it, replace with it.
 */
export function ImageLibrary({
  onChoose,
}: ImageLibraryProps): React.JSX.Element {
  const at = usePlaceInList()
  const { data, error } = useQuery({
    ...imagesQuery(imagesAskOf(at.search, at.place)),
    placeholderData: keepPreviousData,
  })
  const remove = useMutation(deleteImagesOptions(useQueryClient()))
  const [refusal, setRefusal] = useState<string | null>(null)
  const words = at.search.trim()
  const isEmpty = data?.items.length === 0

  async function handleDelete({ id }: SourceSummary): Promise<void> {
    setRefusal(null)
    try {
      const { refusals } = await remove.mutateAsync({ ids: [id] })
      setRefusal(refusals[0]?.reason ?? null)
    } catch (caught) {
      setRefusal(errorMessage(caught, DELETE_FAILED))
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <ListSearch
        label="Search images"
        value={at.search}
        onSearch={at.setSearch}
      />
      <LibraryStatus
        error={
          refusal ?? (error === null ? null : errorMessage(error, LOAD_FAILED))
        }
        empty={isEmpty && words === ''}
      />
      {isEmpty && words !== '' && (
        <p role="status" className="text-body-md text-muted-foreground">
          No images match “{words}”.
        </p>
      )}
      <LibraryGrid className="max-h-96 grid-cols-3 overflow-y-auto">
        {data?.items.map((source) => (
          <LibraryTile key={source.id}>
            <LibraryPicture
              source={source}
              label={`Choose ${source.fileName}`}
              onActivate={() => {
                onChoose(source)
              }}
            />
            <LibraryCaption source={source} />
            <Button
              variant="ghost"
              size="xs"
              aria-label={`Delete ${source.fileName}`}
              onClick={() => void handleDelete(source)}
            >
              Delete
            </Button>
          </LibraryTile>
        ))}
      </LibraryGrid>
      {data && (
        <ListPager label="Pages of images" page={data} onGoTo={at.goTo} />
      )}
    </div>
  )
}
