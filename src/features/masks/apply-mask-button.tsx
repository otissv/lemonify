import { Button } from '@/components/ui/button'

interface ApplyMaskButtonProps {
  onApply: () => void
}

/** Makes a pixel layer's mask permanent (Apply mask, masks decisions 13 and 15): the layer is cleared where the mask hides it, and the mask is deleted. */
export function ApplyMaskButton({
  onApply,
}: ApplyMaskButtonProps): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      title="Clear the layer where the mask hides it, then delete the mask"
      onClick={onApply}
    >
      Apply mask
    </Button>
  )
}
