import { ONLY_PIXEL_LAYERS_PAINT } from '@/features/painting/painting'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { PipelineStep } from '@/features/pipeline/pipeline'

/** Why a tool that works on pixel layers cannot be used on the selected step: `nothingSelected` when there is none, and undefined on a pixel layer. */
export function pixelLayerToolReason(
  nothingSelected: string,
): (step: PipelineStep | undefined) => string | undefined {
  return (step) => {
    if (step === undefined) return nothingSelected
    return isPixelLayer(step) ? undefined : ONLY_PIXEL_LAYERS_PAINT
  }
}
