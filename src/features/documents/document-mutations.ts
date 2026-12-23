import { mutationOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import type {
  DocumentPlace,
  DocumentSummary,
} from '@/features/documents/document'
import {
  deleteDocument,
  updateDocument,
} from '@/features/documents/documents-client'
import { documentLists } from '@/features/documents/documents-queries'
import {
  deleteRowOptions,
  detailsRevisionOf,
  oneAtATime,
  renameRowOptions,
} from '@/features/lists/row-mutations'
import { placeOf, placed } from '@/features/lists/row-order'
import { usePipelineStore } from '@/store/pipeline-store'

type Move = { row: DocumentSummary; place: DocumentPlace }

const CHANGES = {
  lists: documentLists,
  kind: 'document',
  rename: updateDocument,
  remove: deleteDocument,
} as const

export function renameDocumentOptions(client: QueryClient) {
  return renameRowOptions(client, CHANGES)
}

export function deleteDocumentOptions(client: QueryClient) {
  return deleteRowOptions(client, CHANGES)
}

/** Shows the document in its new place in the person's own order at once; it goes back when that is refused. */
export function moveDocumentOptions(client: QueryClient) {
  function show(row: DocumentSummary, place: DocumentPlace): void {
    documentLists.change(client, (page, { sort }) =>
      sort === 'order'
        ? { ...page, items: [...placed(page.items, row, place)] }
        : page,
    )
  }

  return mutationOptions({
    ...oneAtATime(documentLists),
    mutationFn: ({ row, place }: Move) =>
      updateDocument(row.id, {
        detailsRevision: detailsRevisionOf(client, documentLists, row),
        place,
      }),
    onMutate: async ({ row, place }) => {
      await documentLists.startChange(client)
      let from: DocumentPlace | undefined
      documentLists.change(client, (page, { sort }) => {
        if (sort === 'order') from ??= placeOf(page.items, row.id)
        return page
      })
      show(documentLists.row(client, row.id) ?? row, place)
      return { from }
    },
    onSuccess: (saved) => {
      documentLists.put(client, saved)
      usePipelineStore.getState().saveDetails(saved)
    },
    onError: (_error, { row }, shown) => {
      if (shown?.from === undefined) return
      show(documentLists.row(client, row.id) ?? row, shown.from)
    },
    onSettled: () => documentLists.readUnread(client),
  })
}
