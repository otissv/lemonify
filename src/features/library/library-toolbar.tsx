import { RiUploadLine } from '@remixicon/react'
import { useRef } from 'react'

import { Button } from '@/components/ui/button'
import { ACCEPTED_IMAGE_TYPES } from '@/features/documents/use-open-image'
import { IMAGE_SORT_NAMES } from '@/features/library/image-list'
import { ListSearch } from '@/features/lists/list-search'
import { ListSort } from '@/features/lists/list-sort'
import type { ImageSort } from '@/features/sources/image-requests'

const UPLOAD_LABEL = 'Upload images…'

interface LibraryToolbarProps {
  query: string
  sort: ImageSort
  onQueryChange: (query: string) => void
  onSortChange: (sort: ImageSort) => void
  onFiles: (files: ReadonlyArray<File>) => void
}

/** Above the images: search by file name and by meaning, the order, and uploading from this computer. */
export function LibraryToolbar({
  query,
  sort,
  onQueryChange,
  onSortChange,
  onFiles,
}: LibraryToolbarProps): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null)

  function handleChoose(): void {
    input.current?.click()
  }

  function handleFiles(event: React.ChangeEvent<HTMLInputElement>): void {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    if (files.length > 0) onFiles(files)
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="min-w-48 flex-1">
        <ListSearch
          label="Search images"
          value={query}
          onSearch={onQueryChange}
        />
      </div>
      <div className="w-40">
        <ListSort
          label="Sort images"
          value={sort}
          names={IMAGE_SORT_NAMES}
          onSort={onSortChange}
        />
      </div>
      <input
        ref={input}
        type="file"
        accept={ACCEPTED_IMAGE_TYPES}
        multiple
        hidden
        aria-label={`${UPLOAD_LABEL} file`}
        onChange={handleFiles}
      />
      <Button
        variant="secondary"
        size="sm"
        className="h-9"
        onClick={handleChoose}
      >
        <RiUploadLine aria-hidden="true" />
        {UPLOAD_LABEL}
      </Button>
    </div>
  )
}
