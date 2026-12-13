import { useCallback, useState } from 'react'

import { Button } from '@/components/ui/button'
import { AiProgressRow } from '@/features/ai/ai-progress-row'
import { JOIN_CHOICES } from '@/features/masks/colour-range-join'
import { LayerPicker } from '@/features/masks/layer-picker'
import type { SelectionTarget } from '@/features/masks/load-mask-selection'
import { MaskChoice } from '@/features/masks/mask-fields'
import type { SelectionMode } from '@/features/painting/selection-modes'
import { useOnnxMask } from '@/features/masks/use-onnx-mask'
import { AI_TOOLS } from '@/features/ai/ai-tools'
import type { OnnxMaskToolId } from '@/features/ai/onnx-mask'

interface MaskOnnxToolProps {
  /** The tool: Remove background, Depth map, Sky selection or Person selection. */
  tool: OnnxMaskToolId
  documentId: string
  stepId: string
  /** The pixel layers the tool can read: only the layer itself for its own mask that follows it. */
  layers: ReadonlyArray<SelectionTarget>
  /** Whether the result can join a mask that has parts already, by adding, subtracting or intersecting. */
  joinable?: boolean
  /** Called once the result is added, so the settings can close. */
  onAdded?: () => void
}

/**
 * An ONNX mask tool (AI tools decisions 1, 5, 7 and 21 to 23): the plane
 * its model gives for a pixel layer, the subject's matte for Remove
 * background or how near each pixel is for Depth map, is added to the step's
 * mask as one change, which the mask tools can correct, as the tool's CLI
 * command does. A step with no mask is given one that shows only what the
 * plane is white over.
 */
export function MaskOnnxTool({
  tool,
  documentId,
  stepId,
  layers,
  joinable = false,
  onAdded,
}: MaskOnnxToolProps): React.JSX.Element | null {
  const [fromId, setFromId] = useState(layers[0]?.id ?? '')
  const [mode, setMode] = useState<SelectionMode>('add')
  const { progress, progressLabel, problem, blocked, run, cancel } =
    useOnnxMask(documentId, stepId, tool)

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
          {AI_TOOLS[tool].label}
        </Button>
      ) : (
        <AiProgressRow
          label={progressLabel}
          fraction={progress.fraction}
          onCancel={cancel}
        />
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
