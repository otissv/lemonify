import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { SplitButton } from '@/components/ui/split-button'
import type { SourceSummary } from '@/features/documents/document'
import { ImageLibraryDialog } from '@/features/library/image-library-dialog'
import { imagesQuery } from '@/features/sources/images-queries'
import { UploadButton } from '@/features/workflows/upload-button'

interface ImagePickerProps {
  /** Names the controls, e.g. "Operand". */
  label: string
  /** Called with the id of the Source chosen or uploaded. */
  onPick: (sourceId: string) => void
  /** What the upload button says; "Upload <label>…" when left out. */
  uploadLabel?: string
}

const RECENT_IMAGES = imagesQuery({ kind: 'library', limit: 5 })

/** Chooses another image: a new upload, one of the five images uploaded most recently, or any image from the library. */
export function ImagePicker({
  label,
  onPick,
  uploadLabel = `Upload ${label.toLowerCase()}…`,
}: ImagePickerProps): React.JSX.Element {
  const { data: recent } = useQuery(RECENT_IMAGES)
  const [libraryOpen, setLibraryOpen] = useState(false)

  function handleUploaded(uploaded: ReadonlyArray<SourceSummary>): void {
    for (const source of uploaded) onPick(source.id)
  }

  async function handleLibraryChoice(
    chosen: ReadonlyArray<SourceSummary>,
  ): Promise<void> {
    const [first] = chosen
    if (first !== undefined) onPick(first.id)
  }

  return (
    <div className="flex flex-col gap-2">
      <SplitButton
        label={label}
        menuLabel={`Choose an image for ${label.toLowerCase()}`}
        items={[
          ...(recent?.items ?? []).map((source) => (
            <DropdownMenuItem
              key={source.id}
              onSelect={() => onPick(source.id)}
            >
              {source.fileName}
            </DropdownMenuItem>
          )),
          <DropdownMenuItem
            key="library"
            onSelect={() => {
              setLibraryOpen(true)
            }}
          >
            Choose from library…
          </DropdownMenuItem>,
        ]}
      >
        <UploadButton
          label={uploadLabel}
          className="min-w-0 flex-1"
          buttonClassName="w-full flex-1 rounded-r-none"
          onUploaded={handleUploaded}
        />
      </SplitButton>
      <ImageLibraryDialog
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        title="Library"
        description="Choose an image from your library."
        onChoose={handleLibraryChoice}
      />
    </div>
  )
}
