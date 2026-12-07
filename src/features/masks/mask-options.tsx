import { RiDeleteBinLine, RiEqualizerLine } from '@remixicon/react'
import { useCallback, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  HIDE_ALL,
  REVEAL_ALL,
  maskIssue,
  withAddedMaskStep,
  withMaskStep,
  withoutMaskStep,
} from '@/features/masks/mask'
import type { Mask, MaskStep } from '@/features/masks/mask'
import { MaskNumberField } from '@/features/masks/mask-fields'
import { imagePart } from '@/features/masks/mask-part-geometry'
import { ImagePicker } from '@/features/workflows/fields/image-picker'
import {
  MaskPartFields,
  isEditablePart,
} from '@/features/masks/mask-part-fields'
import { MaskRefiner } from '@/features/masks/mask-refiner'
import { maskStepLabel } from '@/features/masks/mask-summary'
import { PERCENT } from '@/lib/numbers'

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
  const handleDensity = useCallback(
    (_name: 'density', density: number): boolean => {
      onChange({ ...mask, density })
      return true
    },
    [mask, onChange],
  )
  return (
    <MaskNumberField
      name="density"
      label="Density (%)"
      value={mask.density}
      min={0}
      max={PERCENT}
      onCommit={handleDensity}
    />
  )
}

interface MaskStepRowProps {
  step: MaskStep
  index: number
  onRemove: (index: number) => void
  /** Changes the step at `index`, answering why the mask cannot take it, or undefined once it is sent. */
  onEdit: (index: number, step: MaskStep) => string | undefined
}

function MaskStepRow({
  step,
  index,
  onRemove,
  onEdit,
}: MaskStepRowProps): React.JSX.Element {
  const label = maskStepLabel(step)
  const partId = useId()
  const [open, setOpen] = useState(false)
  const [problem, setProblem] = useState<string>()
  const editable = isEditablePart(step)

  function handleRemove(): void {
    onRemove(index)
  }

  function handleToggle(): void {
    setOpen(!open)
    setProblem(undefined)
  }

  const handleChange = useCallback(
    (next: MaskStep): boolean => {
      const refused = onEdit(index, next)
      setProblem(refused)
      return refused === undefined
    },
    [index, onEdit],
  )

  return (
    <li className="flex flex-col gap-2 py-1 text-body-md">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate">{label}</span>
        <div className="flex shrink-0 items-center">
          {editable && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Edit ${label}`}
              aria-expanded={open}
              aria-controls={open ? partId : undefined}
              onClick={handleToggle}
            >
              <RiEqualizerLine aria-hidden="true" className="size-4" />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${label}`}
            onClick={handleRemove}
          >
            <RiDeleteBinLine aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </div>
      {editable && open && (
        <fieldset
          id={partId}
          aria-label={label}
          className="flex flex-col gap-3 rounded-md border border-border p-3"
        >
          <MaskPartFields step={step} onChange={handleChange} />
          {problem !== undefined && (
            <p role="alert" className="text-caption text-destructive">
              {problem}
            </p>
          )}
        </fieldset>
      )}
    </li>
  )
}

/** The steps that make the mask, in the order they are worked out, each removable and editable as one change (masks decision 18). */
export function MaskStepList({
  mask,
  onChange,
}: MaskPartProps): React.JSX.Element {
  const headingId = useId()

  const handleRemove = useCallback(
    (index: number): void => {
      onChange(withoutMaskStep(mask, index))
    },
    [mask, onChange],
  )

  const handleEdit = useCallback(
    (index: number, step: MaskStep): string | undefined => {
      const next = withMaskStep(mask, index, step)
      const problem = maskIssue(next)
      if (problem === undefined) onChange(next)
      return problem
    },
    [mask, onChange],
  )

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
              onEdit={handleEdit}
            />
          ))}
        </ol>
      )}
    </div>
  )
}

/** The feather a new Feather step starts with, in the mask's pixels; edited in its row after. */
const NEW_FEATHER_RADIUS = 2
/** How far a new Grow or Shrink step moves the edge, in the mask's pixels. */
const NEW_GROW_BY = 1

const ADJUSTMENTS: ReadonlyArray<{ label: string; step: MaskStep }> = [
  { label: 'Invert', step: { op: 'invert' } },
  { label: 'Feather', step: { op: 'feather', radius: NEW_FEATHER_RADIUS } },
  { label: 'Grow', step: { op: 'grow', by: NEW_GROW_BY } },
  { label: 'Shrink', step: { op: 'grow', by: -NEW_GROW_BY } },
]

function AdjustButton({
  label,
  step,
  onAdd,
}: {
  label: string
  step: MaskStep
  onAdd: (step: MaskStep) => void
}): React.JSX.Element {
  function handleClick(): void {
    onAdd(step)
  }
  return (
    <Button type="button" variant="outline" size="sm" onClick={handleClick}>
      {label}
    </Button>
  )
}

/** Inverts, feathers, grows or shrinks the mask, each a step added at the end of its list as one change, then edited like any step. */
export function MaskAdjustButtons({
  mask,
  onChange,
}: MaskPartProps): React.JSX.Element {
  const [problem, setProblem] = useState<string>()
  const handleAdd = useCallback(
    (step: MaskStep): void => {
      const next = withAddedMaskStep(mask, step)
      const refused = maskIssue(next)
      setProblem(refused)
      if (refused === undefined) onChange(next)
    },
    [mask, onChange],
  )
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {ADJUSTMENTS.map((adjustment) => (
          <AdjustButton
            key={adjustment.label}
            {...adjustment}
            onAdd={handleAdd}
          />
        ))}
      </div>
      {problem !== undefined && (
        <p role="alert" className="text-caption text-destructive">
          {problem}
        </p>
      )}
    </div>
  )
}

/** Adds a library image to the mask's list, by its brightness and placed as a layer is (masks decision 12), as one change; refused past the images a mask may use. */
export function MaskImageAdder({
  mask,
  onChange,
}: MaskPartProps): React.JSX.Element {
  const [problem, setProblem] = useState<string>()
  const handlePick = useCallback(
    (sourceId: string): void => {
      const next = withAddedMaskStep(mask, imagePart(sourceId))
      const refused = maskIssue(next)
      setProblem(refused)
      if (refused === undefined) onChange(next)
    },
    [mask, onChange],
  )
  return (
    <div className="flex flex-col gap-2">
      <ImagePicker
        label="Mask image"
        uploadLabel="Upload a mask image…"
        onPick={handlePick}
      />
      {problem !== undefined && (
        <p role="alert" className="text-caption text-destructive">
          {problem}
        </p>
      )}
    </div>
  )
}

/** A mask's options, for a mask layer in a document or a workflow alike: Show all and Hide all, its density, invert, feather and grow or shrink, an image from the library, and the steps that make it. */
export function MaskOptions({
  mask,
  onChange,
  children,
}: MaskPartProps & {
  /** More ways of adding parts to the mask's list, such as Color Range in a document. */
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-4 px-4 pt-4">
      <MaskPresets mask={mask} onChange={onChange} />
      <MaskDensityField mask={mask} onChange={onChange} />
      <MaskAdjustButtons mask={mask} onChange={onChange} />
      <MaskRefiner mask={mask} onChange={onChange} />
      <MaskImageAdder mask={mask} onChange={onChange} />
      {children}
      <MaskStepList mask={mask} onChange={onChange} />
    </div>
  )
}
