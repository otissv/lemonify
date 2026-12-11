import { RiDeleteBinLine } from '@remixicon/react'
import { useCallback, useId } from 'react'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { HIDE_ALL, REVEAL_ALL, asStepMask, maskOf } from '@/features/masks/mask'
import type { Mask, StepMask } from '@/features/masks/mask'
import { MaskActionButton } from '@/features/masks/mask-action-bar'
import { MaskOptions } from '@/features/masks/mask-options'

/** What a change to a step's own mask sends: the new mask, or null to delete it. */
type OwnMaskChange = (mask: StepMask | null) => void

interface StepMaskSwitchProps {
  label: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
}

/** One switch of a step's mask, named by its label alone. */
function StepMaskSwitch({
  label,
  checked,
  onCheckedChange,
}: StepMaskSwitchProps): React.JSX.Element {
  const id = useId()
  return (
    <div className="flex items-center gap-3">
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
      <Label htmlFor={id}>{label}</Label>
    </div>
  )
}

interface AddStepMaskProps {
  onChange: OwnMaskChange
  children?: React.ReactNode
}

/** Gives a step a mask that shows everything or hides everything, as Photoshop's Add Mask and Add Mask Hide All; for a workflow, whose steps have no sidebar mask menu. */
export function AddStepMask({
  onChange,
  children,
}: AddStepMaskProps): React.JSX.Element {
  function handleReveal(): void {
    onChange(asStepMask(REVEAL_ALL))
  }

  function handleHide(): void {
    onChange(asStepMask(HIDE_ALL))
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" size="sm" onClick={handleReveal}>
        Add mask
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={handleHide}>
        Add hiding mask
      </Button>
      {children}
    </div>
  )
}

interface StepMaskOptionsProps {
  mask: StepMask | undefined
  /** Whether the step is placed like a layer, so its mask can follow it or be pinned to the canvas (masks decision 5). */
  pinnable: boolean
  onChange: OwnMaskChange
  /** What shows while the step has no mask: the ways of adding one, or where they are. */
  adding?: React.ReactNode
  /** Add to mask, with the ways this mask can be added to. */
  children?: React.ReactNode
  /** More actions for the bar at the bottom, beside Delete mask, such as Load as selection and Copy or move. */
  actions?: React.ReactNode
}

/**
 * A step's own mask (masks decisions 3, 5, 7 and 20 to 22): added showing or
 * hiding everything, switched off without losing it, pinned to the canvas on
 * a layer, its mask options, and deleted. Each is one change, for a
 * document's step and a workflow's alike.
 */
export function StepMaskOptions({
  mask,
  pinnable,
  onChange,
  adding,
  children,
  actions,
}: StepMaskOptionsProps): React.JSX.Element {
  const headingId = useId()
  const handleMask = useCallback(
    (next: Mask): void => {
      if (mask === undefined) return
      onChange({ ...next, enabled: mask.enabled, pinned: mask.pinned })
    },
    [mask, onChange],
  )

  function handleEnabled(enabled: boolean): void {
    if (mask !== undefined) onChange({ ...mask, enabled })
  }

  function handlePinned(pinned: boolean): void {
    if (mask !== undefined) onChange({ ...mask, pinned })
  }

  function handleDelete(): void {
    onChange(null)
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-4 px-4 pt-4 pb-4"
    >
      <h3 id={headingId} className="text-label-md">
        Mask
      </h3>
      {mask === undefined ? (
        adding
      ) : (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <StepMaskSwitch
              label="Mask on"
              checked={mask.enabled}
              onCheckedChange={handleEnabled}
            />
            {pinnable && (
              <StepMaskSwitch
                label="Pin to canvas"
                checked={mask.pinned}
                onCheckedChange={handlePinned}
              />
            )}
          </div>
          <MaskOptions
            mask={maskOf(mask)}
            onChange={handleMask}
            actions={
              <>
                {actions}
                <MaskActionButton
                  label="Delete mask"
                  Icon={RiDeleteBinLine}
                  onClick={handleDelete}
                />
              </>
            }
          >
            {children}
          </MaskOptions>
        </>
      )}
    </section>
  )
}
