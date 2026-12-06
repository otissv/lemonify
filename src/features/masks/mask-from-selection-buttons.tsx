import { Button } from '@/components/ui/button'

interface MaskFromSelectionButtonsProps {
  /** Called with whether the mask hides what is selected rather than showing it. */
  onMask: (hide: boolean) => void
}

/** Adds a mask from what is selected (Mask from selection, masks decisions 11 and 13), showing it or hiding it, as Photoshop's Reveal Selection and Hide Selection. */
export function MaskFromSelectionButtons({
  onMask,
}: MaskFromSelectionButtonsProps): React.JSX.Element {
  function handleReveal(): void {
    onMask(false)
  }

  function handleHide(): void {
    onMask(true)
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={handleReveal}>
        Reveal selection
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={handleHide}>
        Hide selection
      </Button>
    </>
  )
}
