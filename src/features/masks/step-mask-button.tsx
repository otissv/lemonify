import { RiContrast2Line } from '@remixicon/react'
import { useCallback, useState } from 'react'

import { Button } from '@/components/ui/button'
import { LayerToolGroupButton } from '@/features/layer-tools/layer-toolbar'
import type { LayerToolGroupItem } from '@/features/layer-tools/layer-toolbar'
import { HIDE_ALL, REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import {
  MASK_ADD_WAYS,
  MaskAddWay,
  SIDEBAR_WAYS,
  isMaskAddWay,
  isPartWay,
} from '@/features/masks/mask-add-ways'
import {
  REMOVE_BACKGROUND_PHASE_LABELS,
  useRemoveBackground,
} from '@/features/masks/use-remove-background'
import { useTransparencyMask } from '@/features/masks/use-transparency-mask'
import { maskFromSelection } from '@/features/painting/painting-actions'
import { setOwnMask } from '@/features/pipeline/pipeline-actions'
import { PERCENT } from '@/lib/numbers'
import { Tool, useUiStore } from '@/store/ui-store'

/** The tool group id the choice shown on every step's mask button is kept under. */
const MASK_GROUP_ID = 'step-mask'
const EDIT_ID = 'mask-edit'
const NO_SELECTION = 'The layer has nothing selected.'
const NO_PICTURE = 'The layer has no picture to read.'
const MASKED = 'The layer has a mask already.'
const NO_COLOURS = 'There is no pixel layer to take colours from.'

/** The ways that make a mask from the pixel layer's own picture or selection. */
const PIXEL_ONLY: ReadonlySet<MaskAddWay> = new Set([
  MaskAddWay.RemoveBackground,
  MaskAddWay.RevealSelection,
  MaskAddWay.HideSelection,
  MaskAddWay.FromTransparency,
])

const FROM_SELECTION: ReadonlySet<MaskAddWay> = new Set([
  MaskAddWay.RevealSelection,
  MaskAddWay.HideSelection,
])

interface StepMaskButtonProps {
  documentId: string
  stepId: string
  /** The step's name, which the button is named after. */
  label: string
  /** Whether the step has a mask of its own already. */
  masked: boolean
  /** Whether the step is a pixel layer, whose own picture Remove background and its selection can make a mask from. */
  pixelLayer: boolean
  /** Whether the pixel layer has an image or a painting of its own. */
  hasPicture: boolean
  /** Whether the pixel layer has something selected. */
  selected: boolean
  /** Whether there is a pixel layer Color Range can take colours from. */
  colourReadable: boolean
}

interface ChoiceState {
  masked: boolean
  hasPicture: boolean
  pixelLayer: boolean
  selected: boolean
  colourReadable: boolean
  /** Why Remove background cannot run now, or undefined when it can. */
  blocked: string | undefined
}

/** Why a way cannot be used now, or undefined when it can. */
function unusableReasonOf(
  way: MaskAddWay,
  { masked, hasPicture, selected, colourReadable, blocked }: ChoiceState,
): string | undefined {
  if (way === MaskAddWay.FromTransparency) {
    if (masked) return MASKED
    return hasPicture ? undefined : NO_PICTURE
  }
  if (FROM_SELECTION.has(way) && !selected) return NO_SELECTION
  if (way === MaskAddWay.ColourRange && !colourReadable) return NO_COLOURS
  if (way === MaskAddWay.RemoveBackground) return blocked
  return undefined
}

/** The menu's items for a step (masks decision 20): every way it can be given a mask or added to, those that cannot be used now greyed out with why. */
function choicesFor(state: ChoiceState): LayerToolGroupItem[] {
  const items: LayerToolGroupItem[] = []
  for (const way of SIDEBAR_WAYS) {
    if (PIXEL_ONLY.has(way) && !state.pixelLayer) continue
    items.push({
      id: way,
      ...MASK_ADD_WAYS[way],
      unusableReason: unusableReasonOf(way, state),
    })
  }
  return items
}

/** The mask a step with none is given before the settings of a way open: Select and Mask refines a mask that shows everything, the others add to one that hides everything. */
function startingMask(way: MaskAddWay): typeof REVEAL_ALL {
  return way === MaskAddWay.SelectAndMask ? REVEAL_ALL : HIDE_ALL
}

/**
 * A step's mask in its sidebar row (painting decision 26), a button with a
 * menu like the layer toolbar's groups. With no mask it shows the way of
 * adding one picked last, and a click adds it; the menu adds any of them.
 * Color Range, Image and Select and Mask, and Remove background on a mask
 * there is, open the mask's options with only that way's settings (masks
 * decision 20). With a mask a click edits it, and a second click goes back
 * to the step.
 */
export function StepMaskButton({
  documentId,
  stepId,
  label,
  masked,
  pixelLayer,
  hasPicture,
  selected,
  colourReadable,
}: StepMaskButtonProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const chosen = useUiStore((state) => state.toolGroupChoices[MASK_GROUP_ID])
  const editing = useUiStore(
    (state) =>
      state.selectedSteps[documentId] === stepId &&
      (state.maskPicked[documentId] ?? false),
  )
  const pickMask = useUiStore((state) => state.pickMask)
  const selectStep = useUiStore((state) => state.selectStep)
  const setActiveTool = useUiStore((state) => state.setActiveTool)
  const chooseInToolGroup = useUiStore((state) => state.chooseInToolGroup)
  const openMaskAdding = useUiStore((state) => state.openMaskAdding)
  const removeBackground = useRemoveBackground(documentId, stepId)
  const transparency = useTransparencyMask(documentId, stepId)
  const items = choicesFor({
    masked,
    hasPicture,
    pixelLayer,
    selected,
    colourReadable,
    blocked: removeBackground.blocked,
  })

  const editMask = useCallback((): void => {
    pickMask(documentId, stepId)
    setActiveTool(Tool.Options)
  }, [documentId, stepId, pickMask, setActiveTool])

  const add = useCallback(
    async (way: MaskAddWay): Promise<void> => {
      if (way === MaskAddWay.RemoveBackground && !masked) {
        const added = await removeBackground.run({
          fromId: stepId,
          mode: 'add',
        })
        if (added) editMask()
        return
      }
      if (way === MaskAddWay.FromTransparency) {
        if (await transparency.run()) editMask()
        return
      }
      if (isPartWay(way)) {
        if (!masked)
          setOwnMask(documentId, stepId, asStepMask(startingMask(way)))
        editMask()
        openMaskAdding(documentId, way)
        return
      }
      if (way === MaskAddWay.Reveal || way === MaskAddWay.Hide) {
        const mask = way === MaskAddWay.Reveal ? REVEAL_ALL : HIDE_ALL
        setOwnMask(documentId, stepId, asStepMask(mask))
      } else {
        maskFromSelection(documentId, stepId, way === MaskAddWay.HideSelection)
      }
      editMask()
    },
    [
      documentId,
      stepId,
      masked,
      removeBackground,
      transparency,
      editMask,
      openMaskAdding,
    ],
  )

  const handlePick = useCallback(
    (id: string): void => {
      if (masked) {
        if (editing) selectStep(documentId, stepId)
        else editMask()
        return
      }
      if (isMaskAddWay(id)) void add(id)
    },
    [masked, editing, documentId, stepId, selectStep, editMask, add],
  )

  const handleChoose = useCallback(
    (id: string): void => {
      setOpen(false)
      if (!isMaskAddWay(id)) return
      chooseInToolGroup(MASK_GROUP_ID, id)
      void add(id)
    },
    [chooseInToolGroup, add],
  )

  const { progress, cancel } = removeBackground
  const problem = removeBackground.problem || transparency.problem
  if (progress !== undefined) {
    const phase = REMOVE_BACKGROUND_PHASE_LABELS[progress.phase]
    const percent = Math.round(progress.fraction * PERCENT)
    return (
      <Button
        type="button"
        variant="secondary"
        size="xs"
        aria-label={`${phase} of ${label}, ${percent}%. Cancel`}
        title={`${phase}… Click to cancel.`}
        onClick={cancel}
      >
        {percent}%
      </Button>
    )
  }

  const usable = items.find(({ id }) => id === chosen) ?? items[0]
  const shown: LayerToolGroupItem = masked
    ? {
        id: EDIT_ID,
        label: `Edit the mask of ${label}`,
        Icon: RiContrast2Line,
        unusableReason: undefined,
      }
    : { ...usable, label: `${usable.label} to ${label}` }
  return (
    <>
      <LayerToolGroupButton
        label={`Mask of ${label}`}
        tools={items}
        shown={shown}
        picked={masked && editing}
        open={open}
        onOpenChange={setOpen}
        onPick={handlePick}
        onChoose={handleChoose}
        size="icon-sm"
        menuSide="bottom"
      />
      {problem !== '' && (
        <span role="alert" className="text-caption text-destructive">
          {problem}
        </span>
      )}
    </>
  )
}
