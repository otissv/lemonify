import { useCallback } from 'react'

import { Button } from '@/components/ui/button'
import { AiProgressRow } from '@/features/ai/ai-progress-row'
import {
  OBJECT_REMOVAL_PHASE_LABELS,
  useObjectRemoval,
} from '@/features/ai/use-object-removal'
import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import { ToolHint, ToolSlider } from '@/features/painting/stroke-tool-options'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import {
  MAX_REMOVAL_BRUSH_SIZE,
  MIN_REMOVAL_BRUSH_SIZE,
  useObjectRemovalStore,
} from '@/store/object-removal-store'

/** The largest size the slider offers; a larger one can be typed. */
const SLIDER_MAX_SIZE = 500

const HINT =
  'Paint over what to remove, then Apply. The fill is added as a new layer above this one.'

/** The brush's size, and buttons that take back the last stroke and clear them all. */
function RemovalBrush({
  documentId,
}: {
  documentId: string
}): React.JSX.Element {
  const brushSize = useObjectRemovalStore((state) => state.brushSize)
  const setBrushSize = useObjectRemovalStore((state) => state.setBrushSize)
  const count = useObjectRemovalStore(
    (state) => state.areas[documentId]?.strokes.length ?? 0,
  )
  const undo = useObjectRemovalStore((state) => state.undo)
  const clear = useObjectRemovalStore((state) => state.clear)
  const handleSize = useCallback(
    ({ size }: Partial<Record<'size', number>>): void => {
      if (size !== undefined) setBrushSize(size)
    },
    [setBrushSize],
  )
  const handleUndo = useCallback(
    (): void => undo(documentId),
    [undo, documentId],
  )
  const handleClear = useCallback(
    (): void => clear(documentId),
    [clear, documentId],
  )
  return (
    <>
      <ToolSlider
        setting="size"
        label="Size"
        unit="px"
        min={MIN_REMOVAL_BRUSH_SIZE}
        max={SLIDER_MAX_SIZE}
        typedMax={MAX_REMOVAL_BRUSH_SIZE}
        value={brushSize}
        onChange={handleSize}
      />
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={count === 0}
          onClick={handleUndo}
        >
          Undo
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={count === 0}
          onClick={handleClear}
        >
          Clear
        </Button>
      </div>
    </>
  )
}

function RemovalApply({
  documentId,
  layerId,
}: {
  documentId: string
  layerId: string
}): React.JSX.Element {
  const { area, progress, problem, blocked, apply, cancel } = useObjectRemoval(
    documentId,
    layerId,
  )
  const handleApply = useCallback(async (): Promise<void> => {
    await apply()
  }, [apply])
  return (
    <>
      {progress === undefined ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={area === undefined || blocked !== undefined}
          onClick={handleApply}
        >
          Apply
        </Button>
      ) : (
        <AiProgressRow
          label={OBJECT_REMOVAL_PHASE_LABELS[progress.phase]}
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
    </>
  )
}

/**
 * Object removal's settings in the Tool options tab (AI tools decisions 16
 * to 20): the brush that paints what to remove, Undo and Clear, and Apply,
 * which fills the area as a new layer above the selected pixel layer, as
 * `document step remove-object` does.
 */
export function ObjectRemovalOptions({
  documentId,
  target,
}: LayerToolOptionsProps): React.JSX.Element {
  const layer =
    target?.kind === 'layer' && isPixelLayer(target.step)
      ? target.step
      : undefined
  return (
    <div className="flex flex-col gap-4">
      <ToolHint>{HINT}</ToolHint>
      <RemovalBrush documentId={documentId} />
      {layer !== undefined && (
        <RemovalApply
          key={layer.id}
          documentId={documentId}
          layerId={layer.id}
        />
      )}
    </div>
  )
}
