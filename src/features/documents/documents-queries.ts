import { queryOptions } from '@tanstack/react-query'

import type { DocumentSummary } from '@/features/documents/document'
import { documentListQuerySchema } from '@/features/documents/document-requests'
import { listDocuments } from '@/features/documents/documents-client'
import type { DocumentListQuery } from '@/features/documents/documents-client'
import { RowLists } from '@/features/lists/row-lists'

/** The lists of documents this tab holds. */
export const documentLists = new RowLists<DocumentSummary, DocumentListQuery>({
  name: 'documents',
  searched: ({ name, source }) => [name, source?.fileName],
})

/** One page of the documents, as asked for; what is left out is what the API takes it to be. */
export function documentListQuery(asked: Partial<DocumentListQuery>) {
  const query: DocumentListQuery = documentListQuerySchema.parse(asked)
  return queryOptions({
    queryKey: [...documentLists.key, query] as const,
    queryFn: ({ signal }) => listDocuments(query, signal),
  })
}
