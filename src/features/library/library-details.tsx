import { onlyImage } from '@/features/library/chosen-images'
import type { ChosenImages } from '@/features/library/chosen-images'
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

interface LibraryDetailsProps {
  chosen: ChosenImages
  /** Changes each time the person chooses images, so what the last action said goes then, and not when the selection only loses images that were deleted. */
  choice: number
}

/** The selected images' details, and under them what can be done with them; with one image, also its caption, with the caption's button in the bar, and what uses it. */
export function LibraryDetails({
  chosen,
  choice,
}: LibraryDetailsProps): React.JSX.Element {
  const single = onlyImage(chosen)
  const usage = useSourceUsage(single?.id)
  const { caption, save } = useImageCaption(single?.id)

  return (
    <LibraryActions
      key={choice}
      chosen={chosen}
      usage={usage}
      barActions={
        single !== undefined && (
          <CaptionEditAction caption={caption} save={save} />
        )
      }
    >
      {chosen.count === 0 && (
        <p className="text-body-md text-muted-foreground">
          There are no images here.
        </p>
      )}
      {chosen.count > 1 && <SelectionFacts chosen={chosen} />}
      {single !== undefined && (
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
