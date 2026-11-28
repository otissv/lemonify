import { useState } from 'react'

import { Button } from '@/components/ui/button'
import type { SourceSummary } from '@/features/documents/document'
import {
  LibraryCaption,
  LibraryGrid,
  LibraryPicture,
  LibraryStatus,
  LibraryTile,
} from '@/features/library/library-parts'
import { useLibrarySources } from '@/features/library/use-library-sources'
import { errorMessage } from '@/lib/error-message'
import { useLibraryStore } from '@/store/library-store'

const DELETE_FAILED = 'The image could not be deleted.'

interface ImageLibraryProps {
  /** Called with the image the person clicked. */
  onChoose: (source: SourceSummary) => void
}

/**
 * The images the person has uploaded, as thumbnails to choose from, newest
 * first, as the library dialog shows them. It reads the list again each time
 * it is shown, and lets an image that nothing uses be deleted. What choosing
 * an image does is up to the caller: open it, insert it, replace with it.
 */
export function ImageLibrary({
  onChoose,
}: ImageLibraryProps): React.JSX.Element {
  const { sources, error: loadError, empty } = useLibrarySources()
  const remove = useLibraryStore((state) => state.remove)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  async function handleDelete(source: SourceSummary): Promise<void> {
    setDeleteError(null)
    try {
      await remove(source.id)
    } catch (caught) {
      setDeleteError(errorMessage(caught, DELETE_FAILED))
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <LibraryStatus error={deleteError ?? loadError} empty={empty} />
      <LibraryGrid className="max-h-96 grid-cols-3 overflow-y-auto">
        {sources.map((source) => (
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
    </div>
  )
}
