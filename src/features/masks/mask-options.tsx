import {
  RiBlurOffLine,
  RiCollapseDiagonalLine,
  RiContrastLine,
  RiDeleteBinLine,
  RiEqualizerLine,
  RiExpandDiagonalLine,
  RiMoreLine,
} from '@remixicon/react'
import type { RemixiconComponentType } from '@remixicon/react'
import { useCallback, useEffect, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import {
  NumberSlider,
  NumberSliderHeader,
  NumberSliderInput,
  NumberSliderLabel,
  NumberSliderTrack,
} from '@/components/ui/number-slider'
import {
  HIDE_ALL,
  REVEAL_ALL,
  maskIssue,
  withAddedMaskStep,
  withMaskStep,
  withoutMaskStep,
} from '@/features/masks/mask'
import type { Mask, MaskStep } from '@/features/masks/mask'
import { MaskActionBar, MaskActionMenu } from '@/features/masks/mask-action-bar'
import {
  MaskEditingProvider,
  useMaskEditing,
} from '@/features/masks/mask-editing'
import {
  MaskPartFields,
  isEditablePart,
} from '@/features/masks/mask-part-fields'
import { maskStepLabel } from '@/features/masks/mask-summary'
import {
  SourcesStatus,
  sourceFileName,
  useLibraryStore,
} from '@/store/library-store'
import { PERCENT } from '@/lib/numbers'

/** The mask's density, from 100% (hides fully) to 0% (hides nothing): the slider follows the pointer and the mask changes once, when it is let go or a value is typed, so a drag is one undo entry. */
function MaskDensitySlider(): React.JSX.Element {
  const { mask, onChange } = useMaskEditing('MaskDensitySlider')
  const [draft, setDraft] = useState(mask.density)

  useEffect(() => {
    setDraft(mask.density)
  }, [mask.density])

  const handleCommit = useCallback(
    (density: number): void => {
      if (density !== mask.density) onChange({ ...mask, density })
    },
    [mask, onChange],
  )

  return (
    <NumberSlider
      label="Density"
      value={draft}
      min={0}
      max={PERCENT}
      onValueChange={setDraft}
      onValueCommit={handleCommit}
    >
      <NumberSliderHeader>
        <NumberSliderLabel />
        <NumberSliderInput unit="%" />
      </NumberSliderHeader>
      <NumberSliderTrack />
    </NumberSlider>
  )
}

interface MaskStepRowProps {
  step: MaskStep
  /** What the row is called, such as "Rectangle · subtract". */
  label: string
  index: number
  onRemove: (index: number) => void
  /** Changes the step at `index`, answering why the mask cannot take it, or undefined once it is sent. */
  onEdit: (index: number, step: MaskStep) => string | undefined
}

function MaskStepRow({
  step,
  label,
  index,
  onRemove,
  onEdit,
}: MaskStepRowProps): React.JSX.Element {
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
    <li className="flex flex-col gap-2 py-0.5 text-body-md">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate">{label}</span>
        <div className="flex shrink-0 items-center">
          {editable && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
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
            size="icon-sm"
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

/** Names library images by id, reading the library first when the mask uses an image and it has not been read; live updates keep it current after. */
function useImageNamesFor(mask: Mask): (sourceId: string) => string {
  const sources = useLibraryStore((state) => state.sources)
  const unread = useLibraryStore((state) => state.status === SourcesStatus.Idle)
  const load = useLibraryStore((state) => state.load)
  const usesImages = mask.steps.some((step) => step.op === 'image')

  useEffect(() => {
    if (usesImages && unread) void load()
  }, [usesImages, unread, load])

  return useCallback(
    (sourceId: string): string => sourceFileName(sources, sourceId),
    [sources],
  )
}

interface MaskStepListProps {
  mask: Mask
  /** Sends the whole mask as one change. */
  onChange: (mask: Mask) => void
  /** Names the list, such as "Mask steps of Photo". */
  label: string
}

/** The steps that make a mask, in the order they are worked out, each removable and editable as one change (masks decisions 18 and 27); nothing while it has none. */
export function MaskStepList({
  mask,
  onChange,
  label,
}: MaskStepListProps): React.JSX.Element | null {
  const nameOfImage = useImageNamesFor(mask)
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

  if (mask.steps.length === 0) return null
  return (
    <ol aria-label={label} className="flex flex-col">
      {mask.steps.map((step, index) => (
        <MaskStepRow
          // biome-ignore lint/suspicious/noArrayIndexKey: mask steps have no ids; their place in the list is what they are
          key={index}
          step={step}
          label={maskStepLabel(step, nameOfImage)}
          index={index}
          onRemove={handleRemove}
          onEdit={handleEdit}
        />
      ))}
    </ol>
  )
}

/** The feather a new Feather step starts with, in the mask's pixels; edited in its row after. */
const NEW_FEATHER_RADIUS = 2
/** How far a new Grow or Shrink step moves the edge, in the mask's pixels. */
const NEW_GROW_BY = 1

const ADJUSTMENTS: ReadonlyArray<{
  label: string
  Icon: RemixiconComponentType
  step: MaskStep
}> = [
  { label: 'Invert', Icon: RiContrastLine, step: { op: 'invert' } },
  {
    label: 'Feather',
    Icon: RiBlurOffLine,
    step: { op: 'feather', radius: NEW_FEATHER_RADIUS },
  },
  {
    label: 'Grow',
    Icon: RiExpandDiagonalLine,
    step: { op: 'grow', by: NEW_GROW_BY },
  },
  {
    label: 'Shrink',
    Icon: RiCollapseDiagonalLine,
    step: { op: 'grow', by: -NEW_GROW_BY },
  },
]

interface AdjustButtonProps {
  label: string
  Icon: RemixiconComponentType
  step: MaskStep
  onAdd: (step: MaskStep) => void
}

function AdjustButton({
  label,
  Icon,
  step,
  onAdd,
}: AdjustButtonProps): React.JSX.Element {
  function handleClick(): void {
    onAdd(step)
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      className="rounded-none first:rounded-l-md last:rounded-r-md"
      onClick={handleClick}
    >
      <Icon aria-hidden="true" className="size-4" />
    </Button>
  )
}

/** Invert, Feather, Grow and Shrink as one group of icons (masks decision 22), each a step added at the end of the mask's list as one change, then edited like any step. */
function MaskAdjustments(): React.JSX.Element {
  const { mask, onChange } = useMaskEditing('MaskAdjustments')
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
      <fieldset
        aria-label="Adjust mask"
        className="m-0 inline-flex w-fit divide-x divide-border rounded-md border border-border p-0"
      >
        {ADJUSTMENTS.map((adjustment) => (
          <AdjustButton
            key={adjustment.label}
            {...adjustment}
            onAdd={handleAdd}
          />
        ))}
      </fieldset>
      {problem !== undefined && (
        <p role="alert" className="text-caption text-destructive">
          {problem}
        </p>
      )}
    </div>
  )
}

/** Resets the whole mask to show or hide everything, keeping its density, as Photoshop's Reveal All and Hide All (masks decision 21). */
function MaskResetMenu(): React.JSX.Element {
  const { mask, onChange } = useMaskEditing('MaskResetMenu')

  function handleShowAll(): void {
    onChange({ ...REVEAL_ALL, density: mask.density })
  }

  function handleHideAll(): void {
    onChange({ ...HIDE_ALL, density: mask.density })
  }

  return (
    <div className="ml-auto">
      <MaskActionMenu label="More mask actions" Icon={RiMoreLine} align="end">
        <DropdownMenuItem onSelect={handleShowAll}>
          Reset to Show all
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={handleHideAll}>
          Reset to Hide all
        </DropdownMenuItem>
      </MaskActionMenu>
    </div>
  )
}

interface MaskOptionsProps {
  mask: Mask
  onChange: (mask: Mask) => void
  /** Add to mask, with the ways this mask can be added to. */
  children?: React.ReactNode
  /** More actions for the bar at the bottom, such as Load as selection or Delete mask. */
  actions?: React.ReactNode
}

/** A mask's options, for a step's mask, a mask layer, in a document or a workflow alike: its density, Invert, Feather, Grow and Shrink, the ways of adding to it given as children, and its actions. The steps that make it are listed in the sidebar (masks decision 27). */
export function MaskOptions({
  mask,
  onChange,
  children,
  actions,
}: MaskOptionsProps): React.JSX.Element {
  return (
    <MaskEditingProvider mask={mask} onChange={onChange}>
      <div className="flex flex-col gap-4">
        <MaskDensitySlider />
        <MaskAdjustments />
        {children}
        <MaskActionBar>
          {actions}
          <MaskResetMenu />
        </MaskActionBar>
      </div>
    </MaskEditingProvider>
  )
}
