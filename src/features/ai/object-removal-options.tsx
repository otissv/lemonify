import { useCallback } from 'react'

import { Button } from '@/components/ui/button'
import { AiProgressRow } from '@/features/ai/ai-progress-row'
import { AreaBrush } from '@/features/ai/area-brush'
import {
  OBJECT_REMOVAL_PHASE_LABELS,
  useObjectRemoval,
} from '@/features/ai/use-object-removal'
import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import { ToolHint } from '@/features/painting/stroke-tool-options'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'

const HINT =
  'Paint over what to remove, then Apply. The fill is added as a new layer above this one.'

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
      <AreaBrush documentId={documentId} />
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
