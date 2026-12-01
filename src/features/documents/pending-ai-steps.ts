import { aiStandIn } from '@/features/ai/ai-stand-ins'
import { planInputCache } from '@/features/documents/browser-plan-inputs'
import { planSteps } from '@/features/pipeline/pipeline'
import { browserLookups } from '@/features/pipeline/plan/plan-input-cache'
import { planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'

/**
 * The next AI step to run in a document, as saved: the first enabled one
 * with no result, as the browser plans it while an engine draws the canvas
 * and no server preview says it (section 4 of the browser preview to-do).
 * Whether each result exists is asked again first, so a step that has just
 * run is not taken for one still waiting.
 */
export async function nextPendingAiStep(
  documentId: string,
): Promise<string | undefined> {
  const session = documentSession(usePipelineStore.getState(), documentId)
  if (session === undefined) return undefined
  planInputCache.forgetAiResults()
  const { pipeline } = session.confirmed
  const plan = await planPipeline(
    pipeline.canvas,
    planSteps(pipeline),
    browserLookups(planInputCache),
    { standIn: aiStandIn },
  )
  return plan.pending[0]?.step.id
}
