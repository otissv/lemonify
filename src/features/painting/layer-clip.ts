import {
  canvasClip,
  findLayerImage,
  layerFrame,
} from '@/features/painting/layer-space'
import { StrokeClipSchema } from '@/features/painting/stroke'
import type { Stroke } from '@/features/painting/stroke'
import { layerSettingsOf } from '@/features/pipeline/layer'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  currentPipeline,
  documentSession,
  usePipelineStore,
} from '@/store/pipeline-store'

/** Where the canvas lies on a pixel layer of the document now, in the layer's own coordinates; undefined while its image is not known. */
export function layerClipNow(
  documentId: string,
  layer: PixelLayerStep,
): Stroke['clip'] | undefined {
  const pipelines = usePipelineStore.getState()
  const pipeline = currentPipeline(pipelines, documentId)
  const session = documentSession(pipelines, documentId)
  if (pipeline === undefined || session === undefined) return undefined
  const found = findLayerImage(session.confirmed.sources, layer.sourceId)
  if (!found.found) return undefined
  const { canvas } = pipeline
  const frame = layerFrame(canvas, found.image, layerSettingsOf(layer))
  return StrokeClipSchema.parse(canvasClip(canvas, frame))
}
