import { RiCornerDownRightLine } from '@remixicon/react'
import { useId } from 'react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/** A place something can be moved to: a name to show, and why it cannot go there when it cannot. */
export type MoveChoice = { key: string; label: string; problem?: string }

interface MoveToItemsProps<T extends MoveChoice> {
  places: ReadonlyArray<T>
  onChoose: (place: T) => void
}

interface MoveToItemProps<T extends MoveChoice> {
  place: T
  onChoose: (place: T) => void
}

function MoveToItem<T extends MoveChoice>({
  place,
  onChoose,
}: MoveToItemProps<T>): React.JSX.Element {
  function handleSelect(): void {
    onChoose(place)
  }

  return (
    <DropdownMenuItem
      disabled={place.problem !== undefined}
      onSelect={handleSelect}
    >
      <span className="flex min-w-0 max-w-64 flex-col">
        <span className="truncate" title={place.label}>
          {place.label}
        </span>
        {place.problem !== undefined && (
          <span className="text-caption text-muted-foreground">
            {place.problem}
          </span>
        )}
      </span>
    </DropdownMenuItem>
  )
}

/** The places something can be moved to, as a labelled group of items in a menu. A place that cannot take it is shown with the reason and cannot be chosen. It knows nothing of what is moved. */
export function MoveToItems<T extends MoveChoice>({
  places,
  onChoose,
}: MoveToItemsProps<T>): React.JSX.Element {
  const headingId = useId()
  return (
    <DropdownMenuGroup aria-labelledby={headingId}>
      <DropdownMenuLabel id={headingId}>Move to</DropdownMenuLabel>
      {places.map((place) => (
        <MoveToItem key={place.key} place={place} onChoose={onChoose} />
      ))}
    </DropdownMenuGroup>
  )
}

interface MoveToMenuProps<T extends MoveChoice> extends MoveToItemsProps<T> {
  /** The name of what is moved, for the button. */
  label: string
}

/** A button that opens the places something can be moved to. It cannot be opened when there is nowhere to go. */
export function MoveToMenu<T extends MoveChoice>({
  label,
  places,
  onChoose,
}: MoveToMenuProps<T>): React.JSX.Element {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Move ${label} to…`}
          title="Move to…"
          disabled={places.length === 0}
        >
          <RiCornerDownRightLine aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <MoveToItems places={places} onChoose={onChoose} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
