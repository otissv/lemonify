import { HIDE_ALL, asStepMask } from '@/features/masks/mask'
import type { MaskStep, StepMask } from '@/features/masks/mask'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'

/**
 * The mask `step` has once `part` is added to the end of its list. A step
 * with no mask is given one that hides everything but the part, so a matte
 * added to a layer leaves only what it selects showing (AI tools decision
 * 5), as Photoshop's Remove Background does.
 */
export function maskWithAddedPart(
  step: PipelineStep,
  part: MaskStep,
): StepMask {
  if (step.kind === PipelineStepKind.MaskLayer)
    return asStepMask({ ...step.mask, steps: [...step.mask.steps, part] })
  if (step.mask === undefined) return asStepMask({ ...HIDE_ALL, steps: [part] })
  return { ...step.mask, steps: [...step.mask.steps, part] }
}
