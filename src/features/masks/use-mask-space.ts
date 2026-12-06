import { canvasFrame } from '@/features/painting/layer-space'
import type { LayerFrame } from '@/features/painting/layer-space'
import { useLayerFrame } from '@/features/painting/use-layer-frame'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import type { Size } from '@/features/pipeline/layer-geometry'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { usePreview } from '@/features/pipeline/use-preview'

/** The pixel layer a step's mask follows, in the layer's own coordinates; undefined for a mask that lies over the canvas. */
function followedLayer(step: PipelineStep): PixelLayerStep | undefined {
  if (step.kind === PipelineStepKind.MaskLayer) return undefined
  if (step.mask?.pinned !== false || !isPixelLayer(step)) return undefined
  return step
}

/** Where a step's mask lies, as drawing on it needs (masks decision 5): its layer's frame for a layer's mask that follows it, else the canvas; undefined until the document is known. */
export function useMaskSpace(
  documentId: string,
  step: PipelineStep,
): { frame: LayerFrame; canvas: Size } | undefined {
  const preview = usePreview(documentId)
  const layer = followedLayer(step)
  const placed = useLayerFrame(documentId, layer)
  if (layer !== undefined) return placed
  if (preview === undefined) return undefined
  const { canvas } = preview.pipeline
  return { frame: canvasFrame(canvas), canvas }
}
