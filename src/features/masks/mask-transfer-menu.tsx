import { RiFileCopyLine } from '@remixicon/react'

import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { MaskActionMenu } from '@/features/masks/mask-action-bar'

/** A step a mask can be moved or copied to. */
export interface MaskDestination {
  id: string
  name: string
}

interface MaskTransferMenuProps {
  /** The other steps of the same picture, in pipeline order. */
  steps: ReadonlyArray<MaskDestination>
  onTransfer: (stepId: string, move: boolean) => void
}

interface DestinationItemProps {
  step: MaskDestination
  move: boolean
  onTransfer: MaskTransferMenuProps['onTransfer']
}

function DestinationItem({
  step,
  move,
  onTransfer,
}: DestinationItemProps): React.JSX.Element {
  function handleSelect(): void {
    onTransfer(step.id, move)
  }

  return (
    <DropdownMenuItem
      onSelect={handleSelect}
      aria-label={`${move ? 'Move' : 'Copy'} to ${step.name}`}
    >
      {step.name}
    </DropdownMenuItem>
  )
}

/**
 * Moves or copies a mask to another step of the same picture (masks
 * decisions 13 and 17), where it lies where it shows on the canvas now, as
 * dragging a mask between layers does in Photoshop.
 */
export function MaskTransferMenu({
  steps,
  onTransfer,
}: MaskTransferMenuProps): React.JSX.Element | null {
  if (steps.length === 0) return null
  return (
    <MaskActionMenu label="Copy or move mask" Icon={RiFileCopyLine}>
      <DropdownMenuLabel>Copy to</DropdownMenuLabel>
      {steps.map((step) => (
        <DestinationItem
          key={`copy-${step.id}`}
          step={step}
          move={false}
          onTransfer={onTransfer}
        />
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuLabel>Move to</DropdownMenuLabel>
      {steps.map((step) => (
        <DestinationItem
          key={`move-${step.id}`}
          step={step}
          move
          onTransfer={onTransfer}
        />
      ))}
    </MaskActionMenu>
  )
}
