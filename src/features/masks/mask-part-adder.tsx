import { RiAddLine, RiArrowDownSLine, RiCloseLine } from '@remixicon/react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { MASK_ADD_WAYS } from '@/features/masks/mask-add-ways'
import type { MaskAddWay } from '@/features/masks/mask-add-ways'

interface MaskPartAdderProps {
  /** The ways Add to mask lists, in order. */
  ways: ReadonlyArray<MaskAddWay>
  /** The way whose settings are open, or undefined while none is. */
  open: MaskAddWay | undefined
  onOpenChange: (way: MaskAddWay | undefined) => void
  /** The settings of the open way. */
  children?: React.ReactNode
}

function WayItem({
  way,
  onPick,
}: {
  way: MaskAddWay
  onPick: (way: MaskAddWay) => void
}): React.JSX.Element {
  const { label, Icon } = MASK_ADD_WAYS[way]

  function handleSelect(): void {
    onPick(way)
  }

  return (
    <DropdownMenuItem onSelect={handleSelect}>
      <Icon aria-hidden="true" className="size-4" />
      {label}
    </DropdownMenuItem>
  )
}

/** Add to mask (masks decision 20): a menu of the ways of adding a part, and only the settings of the one picked. */
export function MaskPartAdder({
  ways,
  open,
  onOpenChange,
  children,
}: MaskPartAdderProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-3">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full justify-between"
          >
            <span className="flex items-center gap-2">
              <RiAddLine aria-hidden="true" className="size-4" />
              Add to mask
            </span>
            <RiArrowDownSLine aria-hidden="true" className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {ways.map((way) => (
            <WayItem key={way} way={way} onPick={onOpenChange} />
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {open !== undefined && children}
    </div>
  )
}

/** The settings of one way of adding to a mask, named after it, with a button that closes them without adding. */
export function MaskAddForm({
  way,
  onClose,
  children,
}: {
  way: MaskAddWay
  onClose: () => void
  children: React.ReactNode
}): React.JSX.Element {
  const { label, Icon } = MASK_ADD_WAYS[way]
  return (
    <fieldset
      aria-label={label}
      className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-label-md">
          <Icon aria-hidden="true" className="size-4" />
          {label}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Close ${label}`}
          title={`Close ${label}`}
          onClick={onClose}
        >
          <RiCloseLine aria-hidden="true" />
        </Button>
      </div>
      {children}
    </fieldset>
  )
}
