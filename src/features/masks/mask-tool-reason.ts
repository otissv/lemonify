import type { LayerTarget } from '@/features/layer-tools/layer-target'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import { isPlacedStep } from '@/features/pipeline/placed-step'

/** Said when a mask follows a layer whose size is known only once it is drawn, so nothing can be drawn on it where it will land. */
export const PIN_MASK_TO_DRAW =
  'Pin this mask to the canvas to draw on it: it follows a layer whose size is only known once it is drawn.'

/** Why a tool that draws on a mask cannot draw on the target's mask now, or undefined when it can; a tool on a layer is never refused here. */
export function maskToolReason(target: LayerTarget): string | undefined {
  if (target.kind !== 'mask') return undefined
  const { step } = target
  if (step.kind === PipelineStepKind.MaskLayer) return undefined
  if (step.mask?.pinned === true || !isPlacedStep(step)) return undefined
  return isPixelLayer(step) ? undefined : PIN_MASK_TO_DRAW
}
