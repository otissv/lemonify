import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { workflowSummaryOf } from '@/features/workflows/workflow-view'
import type { WorkflowView } from '@/features/workflows/workflow-view'
import { workflowLists } from '@/features/workflows/workflows-queries'
import { usePipelineStore } from '@/store/pipeline-store'

/** Puts a workflow just made in the lists and in the editor, from the server's answer, so neither asks for it. */
export function useAddNewWorkflow(): (made: WorkflowView) => void {
  const client = useQueryClient()
  return useCallback(
    (made) => {
      workflowLists.add(client, workflowSummaryOf(made))
      usePipelineStore.getState().confirmWorkflow(made, false)
    },
    [client],
  )
}
