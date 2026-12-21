import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import type { SourceSummary } from '@/features/documents/document'
import { sourceImageUrl } from '@/features/documents/image-urls'
import sampleUrl from '@/features/luts/preview-sample/sample.jpg?url'
import { ImageLibraryDialog } from '@/features/library/image-library-dialog'

/** The choice of the picture shipped with the app, which every LUT is previewed on until another is chosen. */
export const PREVIEW_SAMPLE = 'sample'

/** Where the picture of a choice is read: the sample, or the library image with that id. */
export function previewPictureUrl(choice: string): string {
  return choice === PREVIEW_SAMPLE ? sampleUrl : sourceImageUrl(choice)
}

/** The choice, or the sample when the library no longer has the image chosen. */
export function previewChoice(
  choice: string,
  sources: ReadonlyArray<SourceSummary>,
): string {
  const kept =
    choice === PREVIEW_SAMPLE || sources.some(({ id }) => id === choice)
  return kept ? choice : PREVIEW_SAMPLE
}

const SAMPLE_LABEL = 'Sample picture'

interface LutPreviewPicturePickerProps {
  sources: ReadonlyArray<SourceSummary>
  value: string
  onChange: (choice: string) => void
}

/** Chooses the picture the LUTs are previewed on: the sample, or an image from the library, picked as it is anywhere else. */
export function LutPreviewPicturePicker({
  sources,
  value,
  onChange,
}: LutPreviewPicturePickerProps): React.JSX.Element {
  const id = useId()
  const [open, setOpen] = useState(false)
  const choice = previewChoice(value, sources)
  const name =
    sources.find((source) => source.id === choice)?.fileName ?? SAMPLE_LABEL

  async function handleChoose(
    chosen: ReadonlyArray<SourceSummary>,
  ): Promise<void> {
    const [first] = chosen
    if (first !== undefined) onChange(first.id)
  }

  function handleUseSample(): void {
    onChange(PREVIEW_SAMPLE)
  }

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>Preview picture</Label>
      <div className="flex items-center gap-2">
        <Button
          id={id}
          variant="secondary"
          size="sm"
          title={name}
          aria-label={`Preview picture: ${name}`}
          className="max-w-48 justify-start"
          onClick={() => setOpen(true)}
        >
          <span className="truncate">{name}</span>
        </Button>
        {choice !== PREVIEW_SAMPLE && (
          <Button variant="ghost" size="sm" onClick={handleUseSample}>
            Use sample picture
          </Button>
        )}
      </div>
      <ImageLibraryDialog
        open={open}
        onOpenChange={setOpen}
        title="Preview picture"
        description="Choose the image to preview the LUTs on."
        onChoose={handleChoose}
      />
    </div>
  )
}
