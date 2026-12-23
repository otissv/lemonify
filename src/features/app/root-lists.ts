import { DOCUMENT_LIST } from '@/features/documents/document-list-options'
import type { ListOptions } from '@/features/lists/list-params'
import { WORKFLOW_LIST } from '@/features/workflows/workflow-list-options'

/** The sidebar's lists, which every page keeps in its address. */
export const ROOT_LISTS: ReadonlyArray<ListOptions> = [
  DOCUMENT_LIST,
  WORKFLOW_LIST,
]
