import { RiSearchLine, RiUploadLine } from '@remixicon/react'
import { useRef } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ACCEPTED_IMAGE_TYPES } from '@/features/documents/use-open-image'
import {
  LIBRARY_SORT_LABELS,
  LibrarySort,
  isLibrarySort,
} from '@/features/library/library-view'

const UPLOAD_LABEL = 'Upload images…'

const SORT_CHOICES = Object.values(LibrarySort).map((value) => ({
  value,
  label: LIBRARY_SORT_LABELS[value],
}))

interface LibraryToolbarProps {
  query: string
  sort: LibrarySort
  onQueryChange: (query: string) => void
  onSortChange: (sort: LibrarySort) => void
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

  function handleQuery(event: React.ChangeEvent<HTMLInputElement>): void {
    onQueryChange(event.target.value)
  }

  function handleSort(event: React.ChangeEvent<HTMLSelectElement>): void {
    const { value } = event.target
    if (isLibrarySort(value)) onSortChange(value)
  }

  function handleChoose(): void {
    input.current?.click()
  }

  function handleFiles(event: React.ChangeEvent<HTMLInputElement>): void {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    if (files.length > 0) onFiles(files)
  }

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="relative min-w-48 flex-1">
        <RiSearchLine
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          aria-label="Search the library"
          placeholder="Search by name or meaning"
          className="pl-9"
          value={query}
          onChange={handleQuery}
        />
      </div>
      <select
        aria-label="Sort by"
        value={sort}
        onChange={handleSort}
        className="h-9 rounded-md border border-input bg-transparent px-3 text-body-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {SORT_CHOICES.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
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
