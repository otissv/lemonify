import { RiArrowGoBackLine, RiImageLine } from '@remixicon/react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { SourceSummary } from '@/features/documents/document'
import { sourceImageUrl } from '@/features/documents/image-urls'
import sampleUrl from '@/features/luts/preview-sample/sample.jpg?url'
import { ImageLibraryDialog } from '@/features/library/image-library-dialog'
import { imageQuery } from '@/features/sources/images-queries'
import { LibraryActionButton } from '@/features/library/library-action-button'

/** The choice of the picture shipped with the app, which every LUT is previewed on until another is chosen. */
export const PREVIEW_SAMPLE = 'sample'

/** Where the picture LUTs are previewed on is read: the library image, or the sample without one. */
export function previewPictureUrl(image: SourceSummary | undefined): string {
  return image === undefined ? sampleUrl : sourceImageUrl(image.id)
}

/** The library image a choice is of, or undefined for the sample, which stands in for an image the library no longer has. */
export function usePreviewImage(choice: string): SourceSummary | undefined {
  const { data } = useQuery({
    ...imageQuery(choice),
    enabled: choice !== PREVIEW_SAMPLE,
  })
  return data ?? undefined
}

const SAMPLE_LABEL = 'Sample picture'

interface LutPreviewPicturePickerProps {
  image: SourceSummary | undefined
  onChange: (choice: string) => void
}

/** Chooses the picture the LUTs are previewed on: the sample, or an image from the library, picked as it is anywhere else. Its buttons go in a toolbar. */
export function LutPreviewPicturePicker({
  image,
  onChange,
}: LutPreviewPicturePickerProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const name = image?.fileName ?? SAMPLE_LABEL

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
    <>
      <LibraryActionButton
        label={`Preview picture: ${name}`}
        icon={RiImageLine}
        onClick={() => setOpen(true)}
      />
      {image !== undefined && (
        <LibraryActionButton
          label="Use sample picture"
          icon={RiArrowGoBackLine}
          onClick={handleUseSample}
        />
      )}
      <ImageLibraryDialog
        open={open}
        onOpenChange={setOpen}
        title="Preview picture"
        description="Choose the image to preview the LUTs on."
        onChoose={handleChoose}
      />
    </>
  )
}
