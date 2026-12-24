import type { QueryClient } from '@tanstack/react-query'

import { aiStandIn } from '@/features/ai/ai-stand-ins'
import { aiResultsChanged } from '@/features/documents/drawing-queries'
import { planLookups } from '@/features/documents/plan-lookups'
import { planSteps } from '@/features/pipeline/pipeline'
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
  client: QueryClient,
  documentId: string,
): Promise<string | undefined> {
  const session = documentSession(usePipelineStore.getState(), documentId)
  if (session === undefined) return undefined
  aiResultsChanged(client)
  const { pipeline } = session.confirmed
  const plan = await planPipeline(
    pipeline.canvas,
    planSteps(pipeline),
    planLookups(client, documentId),
    { standIn: aiStandIn },
  )
  return plan.pending[0]?.step.id
}
