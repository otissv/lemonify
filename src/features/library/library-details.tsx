import { useCallback, useState } from 'react'

import type { SourceSummary } from '@/features/documents/document'
import {
  CaptionEditAction,
  ImageCaption,
} from '@/features/library/image-caption'
import { ImageText } from '@/features/library/image-text'
import { LibraryActions } from '@/features/library/library-actions'
import {
  ImageFacts,
  SelectionFacts,
  UsedBy,
} from '@/features/library/library-facts'
import { useImageCaption } from '@/features/library/use-image-caption'
import { useSourceUsage } from '@/features/library/use-source-usage'
import { useLibraryStore } from '@/store/library-store'

interface LibraryDetailsProps {
  selected: ReadonlyArray<SourceSummary>
  /** Changes each time the person chooses images, so what the last action said goes then, and not when the selection only loses images that were deleted. */
  choice: number
}

/** The selected images' details, and under them what can be done with them; with one image, also its caption, with the caption's button in the bar, and what uses it, read again when this page or another tab may have changed it. */
export function LibraryDetails({
  selected,
  choice,
}: LibraryDetailsProps): React.JSX.Element {
  const [version, setVersion] = useState(0)
  const changedElsewhere = useLibraryStore((state) => state.usageVersion)
  const captionVersion = useLibraryStore((state) => state.captionVersion)
  const [only] = selected
  const single = selected.length === 1 ? only : undefined
  const usage = useSourceUsage(single?.id, version + changedElsewhere)
  const { caption, save } = useImageCaption(single?.id, captionVersion)
  const handleChanged = useCallback(() => {
    setVersion((current) => current + 1)
  }, [])

  if (selected.length === 0) {
    return (
      <p className="p-4 text-body-md text-muted-foreground">
        There are no images here.
      </p>
    )
  }

  return (
    <LibraryActions
      key={choice}
      selected={selected}
      usage={usage}
      onChanged={handleChanged}
      barActions={
        single !== undefined && (
          <CaptionEditAction caption={caption} save={save} />
        )
      }
    >
      {single === undefined ? (
        <SelectionFacts sources={selected} />
      ) : (
        <>
          <ImageFacts source={single} />
          <ImageCaption caption={caption} />
          <ImageText key={`text-${single.id}`} sourceId={single.id} />
        </>
      )}
      {usage && <UsedBy usage={usage} />}
    </LibraryActions>
  )
}
