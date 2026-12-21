import { previewPictureRequest } from '@/features/overlay/step-view'
import type { StepView } from '@/features/overlay/step-view'
import { planSteps } from '@/features/pipeline/pipeline'
import type { Pipeline } from '@/features/pipeline/pipeline'
import type { PlannedPipeline } from '@/features/pipeline/plan/browser-plan'
import { stepsBefore, stepsThrough } from '@/features/pipeline/step-input'

/**
 * The steps of the picture the canvas shows, on the document's canvas, as the
 * server's preview picks them: the whole pipeline, or the picture a step view
 * asks for. Undefined when the step viewed is gone.
 */
export function shownPicture(
  pipeline: Pipeline,
  view: StepView | undefined,
): PlannedPipeline | undefined {
  const { canvas } = pipeline
  if (view === undefined) return { canvas, steps: planSteps(pipeline) }
  const { beforeStepId, throughStepId } = previewPictureRequest(pipeline, view)
  if (beforeStepId !== undefined) {
    const steps = stepsBefore(pipeline, beforeStepId)
    return steps === undefined ? undefined : { canvas, steps }
  }
  if (throughStepId !== undefined) {
    const steps = stepsThrough(pipeline, throughStepId)
    return steps === undefined ? undefined : { canvas, steps }
  }
  return { canvas, steps: planSteps(pipeline) }
}
