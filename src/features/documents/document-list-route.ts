import type { QueryClient } from '@tanstack/react-query'
import { redirect } from '@tanstack/react-router'

import { DOCUMENT_LIST } from '@/features/documents/document-list-options'
import { documentListQuery } from '@/features/documents/documents-queries'
import { paramsInAddress, savedAddress } from '@/features/lists/list-params'
import type { Search } from '@/features/lists/list-params'

/**
 * For the `beforeLoad` of a page with the list of documents: goes to the
 * address with what was last chosen for the list in this browser, when it has
 * something the address has not. The list is then read once, as it is shown.
 * The server cannot see what the browser saved, so a page it sends is
 * corrected by `useListParams` instead.
 */
export function openSavedDocumentList(id: string, search: Search): void {
  const saved = savedAddress(search, DOCUMENT_LIST)
  if (saved === undefined) return
  throw redirect({
    to: '/documents/$id',
    params: { id },
    search: saved as never,
    replace: true,
  })
}

/** For the `loader` of such a page: the list as the address asks for it. */
export function loadDocumentList(
  client: QueryClient,
  search: Search,
): Promise<void> {
  const { select: _select, ...asked } = paramsInAddress(search, DOCUMENT_LIST)
  return client.prefetchQuery(documentListQuery(asked))
}
