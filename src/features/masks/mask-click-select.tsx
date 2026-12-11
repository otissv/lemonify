import { useCallback, useState } from 'react'

import { Button } from '@/components/ui/button'
import { AiProgressRow } from '@/features/ai/ai-progress-row'
import { JOIN_CHOICES } from '@/features/masks/colour-range-join'
import { LayerPicker } from '@/features/masks/layer-picker'
import type { SelectionTarget } from '@/features/masks/load-mask-selection'
import { MaskChoice } from '@/features/masks/mask-fields'
import {
  CLICK_SELECT_PHASE_LABELS,
  useClickSelect,
} from '@/features/masks/use-click-select'
import type { SelectionMode } from '@/features/painting/selection-modes'
import { FULL_STRENGTH } from '@/features/painting/selection-modes'
import { useClickSelectStore } from '@/store/click-select-store'

const HINT =
  'Click on the object to select it. Alt-click what to leave out, or drag a box around the object. The selection shows on the picture as you click.'

interface MaskClickSelectProps {
  documentId: string
  stepId: string
  /** The pixel layers the clicks can be on: only the layer itself for its own mask that follows it. */
  layers: ReadonlyArray<SelectionTarget>
  /** Whether the selection can join a mask that has parts already, by adding, subtracting or intersecting. */
  joinable?: boolean
  /** Called once the selection is added, so the settings can close. */
  onAdded?: () => void
}

interface ClickSelectFormProps extends Omit<MaskClickSelectProps, 'layers'> {
  fromId: string
}

/** The clicks so far, with buttons that take back the last and clear them all. */
function ClickMarks({ documentId }: { documentId: string }): React.JSX.Element {
  const count = useClickSelectStore(
    (state) => state.sessions[documentId]?.marks.length ?? 0,
  )
  const undo = useClickSelectStore((state) => state.undo)
  const clear = useClickSelectStore((state) => state.clear)
  const handleUndo = useCallback(
    (): void => undo(documentId),
    [undo, documentId],
  )
  const handleClear = useCallback(
    (): void => clear(documentId),
    [clear, documentId],
  )
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={count === 0}
        onClick={handleUndo}
      >
        Undo last click
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={count === 0}
        onClick={handleClear}
      >
        Clear clicks
      </Button>
    </div>
  )
}

function ClickSelectForm({
  documentId,
  stepId,
  fromId,
  joinable = false,
  onAdded,
}: ClickSelectFormProps): React.JSX.Element {
  const [mode, setMode] = useState<SelectionMode>('add')
  const { prompt, selecting, progress, problem, blocked, apply, cancel } =
    useClickSelect(documentId, stepId, fromId)

  const handleApply = useCallback(async (): Promise<void> => {
    if (await apply({ mode, strength: FULL_STRENGTH })) onAdded?.()
  }, [apply, mode, onAdded])

  return (
    <>
      <p className="text-caption text-muted-foreground">{HINT}</p>
      <ClickMarks documentId={documentId} />
      {joinable && (
        <MaskChoice
          label="Joins the mask"
          value={mode}
          choices={JOIN_CHOICES}
          onChoose={setMode}
        />
      )}
      {progress === undefined ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={prompt === undefined || blocked !== undefined}
          onClick={handleApply}
        >
          Apply
        </Button>
      ) : (
        <AiProgressRow
          label={CLICK_SELECT_PHASE_LABELS[progress.phase]}
          fraction={progress.fraction}
          onCancel={cancel}
        />
      )}
      {selecting && progress === undefined && (
        <p role="status" className="text-caption text-muted-foreground">
          Selecting…
        </p>
      )}
      {blocked !== undefined && (
        <p className="text-caption text-muted-foreground">{blocked}</p>
      )}
      {problem !== '' && (
        <p role="alert" className="text-caption text-destructive">
          {problem}
        </p>
      )}
    </>
  )
}

/**
 * Click to select (AI tools decisions 12 to 15): clicks on a pixel layer in
 * the canvas select an object with AI, shown as they are made, and Apply adds
 * the selection to the step's mask as one change, as `document step
 * click-select` does. A step with no mask is given one that shows only what
 * is selected. The clicks are not kept (decision 14).
 */
export function MaskClickSelect({
  layers,
  ...props
}: MaskClickSelectProps): React.JSX.Element | null {
  const [fromId, setFromId] = useState(layers[0]?.id ?? '')
  if (layers.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      {layers.length > 1 && (
        <LayerPicker
          label="Picture from"
          layers={layers}
          value={fromId}
          onPick={setFromId}
        />
      )}
      <ClickSelectForm key={fromId} {...props} fromId={fromId} />
    </div>
  )
}
