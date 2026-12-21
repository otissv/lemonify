import { RiCornerLeftDownLine } from '@remixicon/react'

import { Button } from '@/components/ui/button'

interface ClipToggleProps {
  /** The step's name. */
  label: string
  /** Whether the step is clipped to the step below it now. */
  clipped: boolean
  onChange: (clipped: boolean) => void
}

/** A button that clips a step to the step below it, or releases it (masks decision 14): pressed while it is clipped. */
export function ClipToggle({
  label,
  clipped,
  onChange,
}: ClipToggleProps): React.JSX.Element {
  function handleClick(): void {
    onChange(!clipped)
  }

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Clip ${label} to the step below`}
      aria-pressed={clipped}
      title={clipped ? 'Release Clipping Mask' : 'Create Clipping Mask'}
      className={clipped ? 'bg-accent' : undefined}
      onClick={handleClick}
    >
      <RiCornerLeftDownLine aria-hidden="true" />
    </Button>
  )
}
