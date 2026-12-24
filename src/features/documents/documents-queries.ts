import { queryOptions } from '@tanstack/react-query'

import type { DocumentSummary } from '@/features/documents/document'
import { documentListQuerySchema } from '@/features/documents/document-requests'
import {
  getDocument,
  listDocuments,
  listInputLayers,
} from '@/features/documents/documents-client'
import type { DocumentListQuery } from '@/features/documents/documents-client'
import { MAX_PAGE_SIZE } from '@/features/lists/list-query'
import { RowLists } from '@/features/lists/row-lists'

/** What a change is about to be made from has to be as the server has it now, so it is asked for each time. */
const AS_IT_IS_NOW = { staleTime: 0, gcTime: 0 } as const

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

/** A document to make something from; the one being edited is in the editor store. */
export function documentQuery(id: string) {
  return queryOptions({
    ...AS_IT_IS_NOW,
    queryKey: ['document', id] as const,
    queryFn: () => getDocument(id),
  })
}

/** The pixel layers of a document, or of one of its groups or embedded document layers, that a workflow's input image can go in. */
export function inputLayersQuery(id: string, stepId?: string) {
  return queryOptions({
    ...AS_IT_IS_NOW,
    queryKey: ['document', id, 'input-layers', stepId] as const,
    queryFn: () => listInputLayers(id, stepId),
  })
}

/** The documents whose names hold `name`, to make a name none of them has. */
export function documentsNamedLikeQuery(name: string) {
  return {
    ...documentListQuery({ q: name, limit: MAX_PAGE_SIZE }),
    ...AS_IT_IS_NOW,
  }
}
