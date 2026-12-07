import { useCallback, useId } from 'react'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { HIDE_ALL, REVEAL_ALL, asStepMask, maskOf } from '@/features/masks/mask'
import type { Mask, StepMask } from '@/features/masks/mask'
import {
  MaskAdjustButtons,
  MaskDensityField,
  MaskImageAdder,
  MaskPresets,
  MaskStepList,
} from '@/features/masks/mask-options'
import { MaskRefiner } from '@/features/masks/mask-refiner'

/** What a change to a step's own mask sends: the new mask, or null to delete it. */
type OwnMaskChange = (mask: StepMask | null) => void

interface StepMaskSwitchProps {
  label: string
  description: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
}

/** One switch of a step's mask, with its label and what it does. */
function StepMaskSwitch({
  label,
  description,
  checked,
  onCheckedChange,
}: StepMaskSwitchProps): React.JSX.Element {
  const id = useId()
  return (
    <div className="flex items-start gap-3">
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
      <div className="flex flex-col gap-1">
        <Label htmlFor={id}>{label}</Label>
        <p className="text-caption text-muted-foreground">{description}</p>
      </div>
    </div>
  )
}

interface AddStepMaskProps {
  onChange: OwnMaskChange
  children?: React.ReactNode
}

/** Gives a step a mask that shows everything or hides everything, as Photoshop's Add Mask and Add Mask Hide All. */
function AddStepMask({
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
  /** More ways of adding a mask, beside Add mask, such as from a pixel layer's selection. */
  adding?: React.ReactNode
  /** More ways of adding parts to the mask's list, such as Color Range in a document. */
  parts?: React.ReactNode
  /** More actions on the mask, beside Delete mask, such as Apply mask on a pixel layer. */
  children?: React.ReactNode
}

/**
 * A step's own mask (masks decisions 3, 5 and 7): added showing or hiding
 * everything, switched off without losing it, pinned to the canvas on a
 * layer, its density and steps, and deleted. Each is one change, for a
 * document's step and a workflow's alike.
 */
export function StepMaskOptions({
  mask,
  pinnable,
  onChange,
  adding,
  parts,
  children,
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
      className="flex flex-col gap-4 px-4 pt-4"
    >
      <h3 id={headingId} className="text-label-md">
        Mask
      </h3>
      {mask === undefined ? (
        <AddStepMask onChange={onChange}>{adding}</AddStepMask>
      ) : (
        <>
          <StepMaskSwitch
            label="Mask on"
            description="Off, the step shows everywhere, and the mask is kept."
            checked={mask.enabled}
            onCheckedChange={handleEnabled}
          />
          {pinnable && (
            <StepMaskSwitch
              label="Pin to canvas"
              description="Pinned, the mask stays where it is when the layer moves, scales or turns."
              checked={mask.pinned}
              onCheckedChange={handlePinned}
            />
          )}
          <MaskPresets mask={maskOf(mask)} onChange={handleMask} />
          <MaskDensityField mask={maskOf(mask)} onChange={handleMask} />
          <MaskAdjustButtons mask={maskOf(mask)} onChange={handleMask} />
          <MaskRefiner mask={maskOf(mask)} onChange={handleMask} />
          <MaskImageAdder mask={maskOf(mask)} onChange={handleMask} />
          {parts}
          <MaskStepList mask={maskOf(mask)} onChange={handleMask} />
          <div className="flex flex-wrap gap-2">
            {children}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleDelete}
            >
              Delete mask
            </Button>
          </div>
        </>
      )}
    </section>
  )
}
