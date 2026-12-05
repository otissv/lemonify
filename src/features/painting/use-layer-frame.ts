import { findLayerImage, layerFrame } from '@/features/painting/layer-space'
import type { LayerFrame } from '@/features/painting/layer-space'
import { layerSettingsOf } from '@/features/pipeline/layer'
import type { ImageLayerStep } from '@/features/pipeline/layer-kinds'
import type { Size } from '@/features/pipeline/layer-geometry'
import { usePreview } from '@/features/pipeline/use-preview'

/** The frame of the layer being painted: where its image is, or undefined when its image is not known. */
export function useLayerFrame(
  documentId: string,
  layer: ImageLayerStep | undefined,
): { frame: LayerFrame; canvas: Size } | undefined {
  const preview = usePreview(documentId)
  if (preview === undefined || layer === undefined) return undefined
  const canvas = preview.pipeline.canvas
  const found = findLayerImage(preview.document.sources, layer.sourceId)
  if (!found.found) return undefined
  return {
    frame: layerFrame(canvas, found.image, layerSettingsOf(layer)),
    canvas,
  }
}
