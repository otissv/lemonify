import { useCallback, useState } from 'react'

import { Button } from '@/components/ui/button'
import type { SourceSummary } from '@/features/documents/document'
import { ImageCaption } from '@/features/library/image-caption'
import { ImageText } from '@/features/library/image-text'
import { LibraryActions } from '@/features/library/library-actions'
import {
  ImageFacts,
  SelectionFacts,
  UsedBy,
} from '@/features/library/library-facts'
import { useSourceUsage } from '@/features/library/use-source-usage'
import { useLibraryStore } from '@/store/library-store'

interface LibraryDetailsProps {
  selected: ReadonlyArray<SourceSummary>
  /** Changes each time the person chooses images, so what the last action said goes then, and not when the selection only loses images that were deleted. */
  choice: number
  onClearSelection: () => void
}

/** The selected images' details and what can be done with them; with one image, also what uses it, read again when this page or another tab may have changed it. */
export function LibraryDetails({
  selected,
  choice,
  onClearSelection,
}: LibraryDetailsProps): React.JSX.Element {
  const [version, setVersion] = useState(0)
  const changedElsewhere = useLibraryStore((state) => state.usageVersion)
  const [only] = selected
  const single = selected.length === 1 ? only : undefined
  const usage = useSourceUsage(single?.id, version + changedElsewhere)
  const handleChanged = useCallback(() => {
    setVersion((current) => current + 1)
  }, [])

  if (selected.length === 0) {
    return (
      <p className="p-4 text-body-md text-muted-foreground">
        Select an image to see its details.
      </p>
    )
  }

  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
      {single === undefined ? (
        <SelectionFacts sources={selected} />
      ) : (
        <>
          <ImageFacts source={single} />
          <ImageCaption key={single.id} sourceId={single.id} />
          <ImageText key={`text-${single.id}`} sourceId={single.id} />
        </>
      )}
      {usage && <UsedBy usage={usage} />}
      <LibraryActions
        key={choice}
        selected={selected}
        usage={usage}
        onChanged={handleChanged}
      />
      <Button variant="ghost" size="sm" onClick={onClearSelection}>
        Clear selection
      </Button>
    </div>
  )
}
