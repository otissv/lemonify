import { DropdownMenuItem } from '@/components/ui/dropdown-menu'

interface ClipMenuItemProps {
  /** Whether the step is clipped to the step below it now. */
  clipped: boolean
  onChange: (clipped: boolean) => void
}

/** The menu item that clips a step to the step below it, or releases it (masks decision 14), named as Photoshop names it. */
export function ClipMenuItem({
  clipped,
  onChange,
}: ClipMenuItemProps): React.JSX.Element {
  function handleSelect(): void {
    onChange(!clipped)
  }

  return (
    <DropdownMenuItem onSelect={handleSelect}>
      {clipped ? 'Release Clipping Mask' : 'Create Clipping Mask'}
    </DropdownMenuItem>
  )
}
