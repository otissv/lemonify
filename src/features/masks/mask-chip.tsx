import { RiContrast2Line } from '@remixicon/react'

import { Button } from '@/components/ui/button'
import { useUiStore } from '@/store/ui-store'

interface MaskChipProps {
  documentId: string
  stepId: string
  /** The step's name, which the chip is named after. */
  label: string
}

/** A step's own mask in its sidebar row: clicking it selects the step and makes the mask what the layer tools work on (painting decision 26); clicking the row itself goes back to the step. */
export function MaskChip({
  documentId,
  stepId,
  label,
}: MaskChipProps): React.JSX.Element {
  const picked = useUiStore(
    (state) =>
      state.selectedSteps[documentId] === stepId &&
      (state.maskPicked[documentId] ?? false),
  )
  const pickMask = useUiStore((state) => state.pickMask)

  function handleClick(): void {
    pickMask(documentId, stepId)
  }

  return (
    <Button
      type="button"
      variant={picked ? 'secondary' : 'ghost'}
      size="icon-sm"
      aria-label={`Edit the mask of ${label}`}
      aria-pressed={picked}
      title="Edit this step's mask with the layer tools"
      onClick={handleClick}
    >
      <RiContrast2Line aria-hidden="true" className="size-4" />
    </Button>
  )
}
