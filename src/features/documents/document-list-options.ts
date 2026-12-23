import { DOCUMENT_SORTS } from '@/features/documents/document'
import type { DocumentSort } from '@/features/documents/document'
import type { ListOptions } from '@/features/lists/list-params'

/** The sidebar's list of documents, which every page keeps in its address. */
export const DOCUMENT_LIST: ListOptions<typeof DOCUMENT_SORTS> = {
  list: 'documents',
  prefix: 'documents',
  sorts: DOCUMENT_SORTS,
}

export const DOCUMENT_SORT_NAMES: Readonly<Record<DocumentSort, string>> = {
  order: 'My order',
  changed: 'Last changed',
  newest: 'Newest first',
  name: 'Name',
}
