import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useCallback } from 'react'

import { summaryOf } from '@/features/documents/document'
import type { DocumentView } from '@/features/documents/document'
import { documentLists } from '@/features/documents/documents-queries'
import { usePipelineStore } from '@/store/pipeline-store'

/** Puts a document just made in the lists and in the editor, from the server's answer, so neither asks for it. */
export function useAddNewDocument(): (made: DocumentView) => void {
  const client = useQueryClient()
  return useCallback(
    (made) => {
      documentLists.add(client, summaryOf(made))
      usePipelineStore.getState().confirmDocument(made, false)
    },
    [client],
  )
}

/** Adds a document just made, and opens it. */
export function useShowNewDocument(): (made: DocumentView) => Promise<void> {
  const add = useAddNewDocument()
  const navigate = useNavigate()
  return useCallback(
    async (made) => {
      add(made)
      await navigate({ to: '/documents/$id', params: { id: made.id } })
    },
    [add, navigate],
  )
}
