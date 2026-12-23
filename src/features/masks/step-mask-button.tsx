import { RiContrast2Line, RiDeleteBinLine } from '@remixicon/react'
import { useCallback, useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { LayerToolGroupButton } from '@/features/layer-tools/layer-toolbar'
import type { LayerToolGroupItem } from '@/features/layer-tools/layer-toolbar'
import { HIDE_ALL, REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import {
  MASK_ADD_WAYS,
  MaskAddWay,
  PIXEL_STARTERS,
  STARTER_WAYS,
  isMaskAddWay,
} from '@/features/masks/mask-add-ways'
import { useTransparencyMask } from '@/features/masks/use-transparency-mask'
import { maskFromSelection } from '@/features/painting/painting-actions'
import { setOwnMask } from '@/features/pipeline/pipeline-actions'
import { Tool, useUiStore } from '@/store/ui-store'

const EDIT_ID = 'mask-edit'
const DELETE_ID = 'mask-delete'
const NO_MASK = 'The step has no mask.'
const NO_SELECTION = 'The layer has nothing selected.'
const NO_PICTURE = 'The layer has no picture to read.'

/** What each way starts, as the question before it replaces a mask names it. */
const STARTED: Readonly<Partial<Record<MaskAddWay, string>>> = {
  [MaskAddWay.Reveal]: 'a mask',
  [MaskAddWay.Hide]: 'a hiding mask',
  [MaskAddWay.RevealSelection]: 'a mask revealing the selection',
  [MaskAddWay.HideSelection]: 'a mask hiding the selection',
  [MaskAddWay.FromTransparency]: 'a mask from transparency',
}

interface StepMaskButtonProps {
  documentId: string
  stepId: string
  /** The step's name, which the button is named after. */
  label: string
  /** Whether the step has a mask of its own already, which a new one replaces. */
  masked: boolean
  /** Whether the step is a pixel layer, whose selection and picture a mask can start from. */
  pixelLayer: boolean
  /** Whether the pixel layer has an image or a painting of its own. */
  hasPicture: boolean
  /** Whether the pixel layer has something selected. */
  selected: boolean
}

interface StarterState {
  masked: boolean
  pixelLayer: boolean
  hasPicture: boolean
  selected: boolean
}

function unusableReasonOf(
  way: MaskAddWay,
  { hasPicture, selected }: StarterState,
): string | undefined {
  if (way === MaskAddWay.FromTransparency)
    return hasPicture ? undefined : NO_PICTURE
  if (way === MaskAddWay.RevealSelection || way === MaskAddWay.HideSelection)
    return selected ? undefined : NO_SELECTION
  return undefined
}

/** The ways of starting the step's mask (masks decision 26), those that cannot be used now greyed out with why. */
function startersFor(state: StarterState): LayerToolGroupItem[] {
  const items: LayerToolGroupItem[] = []
  for (const way of STARTER_WAYS) {
    if (PIXEL_STARTERS.has(way) && !state.pixelLayer) continue
    items.push({
      id: way,
      ...MASK_ADD_WAYS[way],
      unusableReason: unusableReasonOf(way, state),
    })
  }
  items.push({
    id: DELETE_ID,
    label: 'Delete mask',
    Icon: RiDeleteBinLine,
    unusableReason: state.masked ? undefined : NO_MASK,
  })
  return items
}

/**
 * A step's mask in its sidebar row (painting decision 26, masks decisions 26
 * and 28): a click shows the mask's options, where a step with none is given
 * one, and a second click goes back to the step. Its menu starts the mask
 * one of five ways, asking first when that replaces a mask the step has, and
 * deletes the mask.
 */
export function StepMaskButton({
  documentId,
  stepId,
  label,
  masked,
  pixelLayer,
  hasPicture,
  selected,
}: StepMaskButtonProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [replacing, setReplacing] = useState<MaskAddWay | undefined>()
  const editing = useUiStore(
    (state) =>
      state.selectedSteps[documentId] === stepId &&
      (state.maskPicked[documentId] ?? false),
  )
  const pickMask = useUiStore((state) => state.pickMask)
  const selectStep = useUiStore((state) => state.selectStep)
  const setActiveTool = useUiStore((state) => state.setActiveTool)
  const transparency = useTransparencyMask(documentId, stepId)
  const name = `Edit the mask of ${label}`

  const editMask = useCallback((): void => {
    pickMask(documentId, stepId)
    setActiveTool(Tool.Options)
  }, [documentId, stepId, pickMask, setActiveTool])

  const start = useCallback(
    async (way: MaskAddWay): Promise<void> => {
      if (way === MaskAddWay.FromTransparency) {
        if (await transparency.run()) editMask()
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
    [documentId, stepId, transparency, editMask],
  )

  const handlePick = useCallback((): void => {
    if (editing) selectStep(documentId, stepId)
    else editMask()
  }, [editing, documentId, stepId, selectStep, editMask])

  const handleChoose = useCallback(
    (id: string): void => {
      setOpen(false)
      if (id === DELETE_ID) {
        setOwnMask(documentId, stepId, null)
        return
      }
      if (!isMaskAddWay(id)) return
      if (masked) setReplacing(id)
      else void start(id)
    },
    [masked, start, documentId, stepId],
  )

  function handleConfirm(): void {
    if (replacing !== undefined) void start(replacing)
    setReplacing(undefined)
  }

  function handleDialogChange(isOpen: boolean): void {
    if (!isOpen) setReplacing(undefined)
  }

  const shown: LayerToolGroupItem = {
    id: EDIT_ID,
    label: name,
    Icon: RiContrast2Line,
    unusableReason: undefined,
  }
  return (
    <>
      <LayerToolGroupButton
        label={`Mask of ${label}`}
        tools={startersFor({ masked, pixelLayer, hasPicture, selected })}
        shown={shown}
        picked={editing}
        open={open}
        onOpenChange={setOpen}
        onPick={handlePick}
        onChoose={handleChoose}
        size="icon-sm"
        menuSide="bottom"
      />
      {transparency.problem !== '' && (
        <span
          role="alert"
          className="order-last basis-full text-caption text-destructive"
        >
          {transparency.problem}
        </span>
      )}
      <AlertDialog
        open={replacing !== undefined}
        onOpenChange={handleDialogChange}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace the mask of {label}?</AlertDialogTitle>
            <AlertDialogDescription>
              Adding {replacing === undefined ? '' : STARTED[replacing]} will
              delete the current mask.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirm}>
              Replace
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
