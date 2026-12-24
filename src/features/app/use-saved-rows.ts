import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { summaryOf } from '@/features/documents/document'
import { documentLists } from '@/features/documents/documents-queries'
import { workflowSummaryOf } from '@/features/workflows/workflow-view'
import { workflowLists } from '@/features/workflows/workflows-queries'
import { usePipelineStore } from '@/store/pipeline-store'

/** Keeps the lists' rows as the server last answered for the documents and workflows being edited, so an edit never reads a list again (decision 7 of the server data to-do). */
export function useSavedRows(): void {
  const client = useQueryClient()
  useEffect(
    () =>
      usePipelineStore.subscribe(({ sessions }, before) => {
        if (sessions === before.sessions) return
        for (const [id, session] of Object.entries(sessions)) {
          if (session === undefined) continue
          if (session.confirmed === before.sessions[id]?.confirmed) continue
          if (session.kind === 'document') {
            documentLists.put(client, summaryOf(session.confirmed))
          } else if (session.kind === 'workflow') {
            workflowLists.put(client, workflowSummaryOf(session.confirmed))
          }
        }
      }),
    [client],
  )
}
