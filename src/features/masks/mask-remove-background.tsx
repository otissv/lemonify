import { useCallback, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { JOIN_CHOICES } from '@/features/masks/colour-range-join'
import { LayerPicker } from '@/features/masks/layer-picker'
import type { SelectionTarget } from '@/features/masks/load-mask-selection'
import { MaskChoice } from '@/features/masks/mask-fields'
import type { SelectionMode } from '@/features/painting/selection-modes'
import { PERCENT } from '@/lib/numbers'
import {
  REMOVE_BACKGROUND_PHASE_LABELS,
  useRemoveBackground,
} from '@/features/masks/use-remove-background'
import type { RemoveBackgroundProgressState } from '@/features/masks/use-remove-background'

interface MaskRemoveBackgroundProps {
  documentId: string
  stepId: string
  /** The pixel layers the matte can be worked out from: only the layer itself for its own mask that follows it. */
  layers: ReadonlyArray<SelectionTarget>
  /** Whether the matte can join a mask that has parts already, by adding, subtracting or intersecting. */
  joinable?: boolean
  /** Called once the matte is added, so the settings can close. */
  onAdded?: () => void
}

interface ProgressRowProps {
  progress: RemoveBackgroundProgressState
  onCancel: () => void
}

function ProgressRow({
  progress,
  onCancel,
}: ProgressRowProps): React.JSX.Element {
  const percent = Math.round(progress.fraction * PERCENT)
  const label = REMOVE_BACKGROUND_PHASE_LABELS[progress.phase]
  return (
    <div className="flex flex-col gap-1.5">
      <p role="status" className="text-caption text-muted-foreground">
        {label}… {percent}%
      </p>
      <div className="flex items-center gap-3">
        <Progress
          value={percent}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={PERCENT}
          aria-valuenow={percent}
          className="h-1.5 flex-1"
        />
        <Button variant="secondary" size="xs" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

/**
 * Remove background (AI tools decisions 1, 5 and 7): the AI matte of a
 * pixel layer's subject is added to the step's mask as one change, which the
 * mask tools can correct, as `document step remove-background` does. A
 * step with no mask is given one that shows only the subject.
 */
export function MaskRemoveBackground({
  documentId,
  stepId,
  layers,
  joinable = false,
  onAdded,
}: MaskRemoveBackgroundProps): React.JSX.Element | null {
  const [fromId, setFromId] = useState(layers[0]?.id ?? '')
  const [mode, setMode] = useState<SelectionMode>('add')
  const { progress, problem, blocked, run, cancel } = useRemoveBackground(
    documentId,
    stepId,
  )

  const handleClick = useCallback(async (): Promise<void> => {
    if (await run({ fromId, mode })) onAdded?.()
  }, [run, fromId, mode, onAdded])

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
          disabled={blocked !== undefined}
          onClick={handleClick}
        >
          Remove background
        </Button>
      ) : (
        <ProgressRow progress={progress} onCancel={cancel} />
      )}
      {blocked !== undefined && (
        <p className="text-caption text-muted-foreground">{blocked}</p>
      )}
      {problem !== '' && (
        <p role="alert" className="text-caption text-destructive">
          {problem}
        </p>
      )}
    </div>
  )
}
