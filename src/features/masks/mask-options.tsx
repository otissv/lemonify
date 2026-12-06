import { RiDeleteBinLine } from '@remixicon/react'
import { useEffect, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { HIDE_ALL, REVEAL_ALL, withoutMaskStep } from '@/features/masks/mask'
import type { Mask, MaskStep } from '@/features/masks/mask'
import { maskStepLabel } from '@/features/masks/mask-summary'
import { PERCENT, clamp } from '@/lib/numbers'

interface MaskPartProps {
  mask: Mask
  onChange: (mask: Mask) => void
}

/** Makes the whole mask show everything or hide everything, keeping its density, as Photoshop's Reveal All and Hide All. */
export function MaskPresets({
  mask,
  onChange,
}: MaskPartProps): React.JSX.Element {
  function handleShowAll(): void {
    onChange({ ...REVEAL_ALL, density: mask.density })
  }

  function handleHideAll(): void {
    onChange({ ...HIDE_ALL, density: mask.density })
  }

  return (
    <div className="flex gap-2">
      <Button type="button" variant="outline" size="sm" onClick={handleShowAll}>
        Show all
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={handleHideAll}>
        Hide all
      </Button>
    </div>
  )
}

/** The mask's density, from 100% (hides fully) to 0% (hides nothing), set when the field is left or Enter is pressed, so typing is one undo entry. */
export function MaskDensityField({
  mask,
  onChange,
}: MaskPartProps): React.JSX.Element {
  const id = useId()
  const committed = String(mask.density)
  const [text, setText] = useState(committed)

  useEffect(() => {
    setText(committed)
  }, [committed])

  function commit(): void {
    const value = Number(text)
    if (text.trim() === '' || !Number.isFinite(value)) {
      setText(committed)
      return
    }
    const density = clamp(value, 0, PERCENT)
    setText(String(density))
    if (density !== mask.density) onChange({ ...mask, density })
  }

  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setText(event.target.value)
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Enter') commit()
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Density (%)</Label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        max={PERCENT}
        value={text}
        onChange={handleChange}
        onBlur={commit}
        onKeyDown={handleKeyDown}
      />
    </div>
  )
}

interface MaskStepRowProps {
  step: MaskStep
  index: number
  onRemove: (index: number) => void
}

function MaskStepRow({
  step,
  index,
  onRemove,
}: MaskStepRowProps): React.JSX.Element {
  const label = maskStepLabel(step)

  function handleRemove(): void {
    onRemove(index)
  }

  return (
    <li className="flex items-center justify-between gap-2 py-1 text-body-md">
      <span className="truncate">{label}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Remove ${label}`}
        onClick={handleRemove}
      >
        <RiDeleteBinLine aria-hidden="true" className="size-4" />
      </Button>
    </li>
  )
}

/** The steps that make the mask, in the order they are worked out, each removable as one change. */
export function MaskStepList({
  mask,
  onChange,
}: MaskPartProps): React.JSX.Element {
  const headingId = useId()

  function handleRemove(index: number): void {
    onChange(withoutMaskStep(mask, index))
  }

  return (
    <div className="flex flex-col gap-1">
      <h3 id={headingId} className="text-label-md">
        Mask steps
      </h3>
      {mask.steps.length === 0 ? (
        <p className="text-caption text-muted-foreground">
          No steps: the mask hides everything.
        </p>
      ) : (
        <ol aria-labelledby={headingId} className="flex flex-col">
          {mask.steps.map((step, index) => (
            <MaskStepRow
              // biome-ignore lint/suspicious/noArrayIndexKey: mask steps have no ids; their place in the list is what they are
              key={index}
              step={step}
              index={index}
              onRemove={handleRemove}
            />
          ))}
        </ol>
      )}
    </div>
  )
}

/** A mask's options, for a mask layer in a document or a workflow alike: Show all and Hide all, its density, and the steps that make it. */
export function MaskOptions({
  mask,
  onChange,
}: MaskPartProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-4 px-4 pt-4">
      <MaskPresets mask={mask} onChange={onChange} />
      <MaskDensityField mask={mask} onChange={onChange} />
      <MaskStepList mask={mask} onChange={onChange} />
    </div>
  )
}
