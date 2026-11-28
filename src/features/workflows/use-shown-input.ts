import { shownWorkflow } from '@/features/pipeline/pipeline-session'
import { shownInputOf } from '@/features/workflows/shown-input'
import { usePipelineStore, workflowSession } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'

/** The input image the workflow's diagram pictures draw now, with its edits not yet saved; undefined while it has none or is not loaded. */
export function useShownInput(workflowId: string): string | undefined {
  const chosen = useUiStore((state) => state.chosenInputs[workflowId])
  return usePipelineStore((state) => {
    const session = workflowSession(state, workflowId)
    if (session === undefined) return undefined
    return shownInputOf(shownWorkflow(session).inputs, chosen)
  })
}
