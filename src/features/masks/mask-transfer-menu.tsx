import { DropdownButton } from '@/components/ui/dropdown-button'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'

/** A step a mask can be moved or copied to. */
export interface MaskDestination {
  id: string
  name: string
}

interface MaskTransferMenuProps {
  /** The other steps of the same picture, in pipeline order. */
  steps: ReadonlyArray<MaskDestination>
  /** Why the last move or copy could not be made, or '' when it was. */
  notice: string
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
  notice,
  onTransfer,
}: MaskTransferMenuProps): React.JSX.Element | null {
  if (steps.length === 0) return null
  return (
    <div className="flex flex-col gap-1">
      <DropdownButton label="Copy or move mask">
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
      </DropdownButton>
      <p role="status" className="text-caption text-muted-foreground">
        {notice}
      </p>
    </div>
  )
}
