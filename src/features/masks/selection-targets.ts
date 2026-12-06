import type { SelectionTarget } from '@/features/masks/load-mask-selection'
import type { MaskDestination } from '@/features/masks/mask-transfer-menu'
import { samePictureSteps } from '@/features/masks/loaded-mask-shape'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { Pipeline } from '@/features/pipeline/pipeline'
import { stepLabel } from '@/features/workflows/workflow-steps'

/** The pixel layers in the same picture that step `stepId`'s mask can be loaded onto as a selection (masks decision 16): the step itself first when it is one, then the others in pipeline order. */
export function selectionTargets(
  pipeline: Pipeline,
  stepId: string,
): SelectionTarget[] {
  const own: SelectionTarget[] = []
  const others: SelectionTarget[] = []
  for (const step of samePictureSteps(pipeline.steps)) {
    if (!isPixelLayer(step)) continue
    const target = { id: step.id, name: stepLabel(step) }
    if (step.id === stepId) own.push(target)
    else others.push(target)
  }
  return [...own, ...others]
}

/** The other steps of the same picture a step's mask can be moved or copied to (masks decision 17), in pipeline order. */
export function maskDestinations(
  pipeline: Pipeline,
  stepId: string,
): MaskDestination[] {
  const found: MaskDestination[] = []
  for (const step of samePictureSteps(pipeline.steps))
    if (step.id !== stepId) found.push({ id: step.id, name: stepLabel(step) })
  return found
}
