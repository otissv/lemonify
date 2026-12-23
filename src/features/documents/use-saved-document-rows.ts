import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { summaryOf } from '@/features/documents/document'
import { putDocumentRow } from '@/features/documents/documents-queries'
import { usePipelineStore } from '@/store/pipeline-store'

/** Keeps the lists' rows as the server last answered for the documents being edited, so an edit never reads a list again (decision 7 of the server data to-do). */
export function useSavedDocumentRows(): void {
  const client = useQueryClient()
  useEffect(
    () =>
      usePipelineStore.subscribe(({ sessions }, before) => {
        if (sessions === before.sessions) return
        for (const [id, session] of Object.entries(sessions)) {
          if (session?.kind !== 'document') continue
          if (session.confirmed === before.sessions[id]?.confirmed) continue
          putDocumentRow(client, summaryOf(session.confirmed))
        }
      }),
    [client],
  )
}
