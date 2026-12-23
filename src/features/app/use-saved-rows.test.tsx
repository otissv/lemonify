import { QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import { summaryOf } from '@/features/documents/document'
import { listDocuments } from '@/features/documents/documents-client'
import { documentListQuery } from '@/features/documents/documents-queries'
import { useSavedRows } from '@/features/app/use-saved-rows'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import { documentPage, documentView } from '@/test/document-fixtures'

vi.mock('@/features/documents/documents-client', () => ({
  listDocuments: vi.fn(),
  updateDocument: vi.fn(),
  deleteDocument: vi.fn(),
}))

beforeEach(resetStores)

describe('the rows of the documents being edited', () => {
  it('follow what the server answered to an edit, such as another original image, without a request', () => {
    const client = createQueryClient()
    const { queryKey } = documentListQuery({})
    const view = documentView([], 'd1')
    usePipelineStore.getState().confirmDocument(view, true)
    client.setQueryData(queryKey, documentPage(summaryOf(view)))
    renderHook(() => useSavedRows(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    })

    usePipelineStore.getState().settleOperation({
      kind: 'document',
      view: { ...view, revision: 1, source: null },
    })

    expect(client.getQueryData(queryKey)?.items[0]).toMatchObject({
      id: 'd1',
      revision: 1,
      source: null,
    })
    expect(listDocuments).not.toHaveBeenCalled()
  })
})
