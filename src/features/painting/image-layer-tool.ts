import { ONLY_IMAGE_LAYERS_PAINT } from '@/features/painting/painting'
import { isImageLayer } from '@/features/pipeline/layer-kinds'
import type { PipelineStep } from '@/features/pipeline/pipeline'

/** Why a tool that works on image layers cannot be used on the selected step: `nothingSelected` when there is none, and undefined on an image layer. */
export function imageLayerToolReason(
  nothingSelected: string,
): (step: PipelineStep | undefined) => string | undefined {
  return (step) => {
    if (step === undefined) return nothingSelected
    return isImageLayer(step) ? undefined : ONLY_IMAGE_LAYERS_PAINT
  }
}
