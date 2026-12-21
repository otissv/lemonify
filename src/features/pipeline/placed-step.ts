import { isLayerStep } from '@/features/pipeline/layer-kinds'
import { PipelineStepKind } from '@/features/pipeline/pipeline'

/** Whether a step is placed on the picture like a layer (a layer or an embedded document layer), so its own mask follows it unless pinned to the canvas (masks decision 5). */
export function isPlacedStep(step: { kind: string }): boolean {
  return isLayerStep(step) || step.kind === PipelineStepKind.EmbeddedDocument
}
