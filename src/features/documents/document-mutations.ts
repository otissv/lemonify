import { mutationOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import type { DocumentSummary } from '@/features/documents/document'
import {
  deleteDocument,
  updateDocument,
} from '@/features/documents/documents-client'
import type { DocumentDetails } from '@/features/documents/documents-client'
import {
  DOCUMENT_DETAILS,
  changeDocumentLists,
  heldDocumentRow,
  putDocumentRow,
  readUnreadDocumentLists,
  startDocumentListChange,
} from '@/features/documents/documents-queries'
import { forgetItem } from '@/store/forget-item'
import { usePipelineStore } from '@/store/pipeline-store'

export type DocumentPlace = NonNullable<DocumentDetails['place']>

type Row = DocumentSummary
type Rename = { row: Row; name: string }
type Move = { row: Row; place: DocumentPlace }
type Removal = { row: Row }

/** Changes to the list are sent one at a time, so each names the revision the one before it left. */
const ONE_AT_A_TIME = {
  mutationKey: DOCUMENT_DETAILS,
  scope: { id: DOCUMENT_DETAILS.join('.') },
}

function withoutRow(items: ReadonlyArray<Row>, id: string): Row[] {
  return items.filter((item) => item.id !== id)
}

/** `items` with `row` beside the one `place` names, or as they were when that one is not among them. */
function placed(
  items: ReadonlyArray<Row>,
  row: Row,
  place: DocumentPlace,
): ReadonlyArray<Row> {
  const beside = 'before' in place ? place.before : place.after
  if (beside === row.id) return items
  const rest = withoutRow(items, row.id)
  const at = rest.findIndex(({ id }) => id === beside)
  if (at === -1) return items
  const start = 'before' in place ? at : at + 1
  return [...rest.slice(0, start), row, ...rest.slice(start)]
}

/** Where a row is among the others: after the one before it, or before the first. */
function placeOf(
  items: ReadonlyArray<Row>,
  id: string,
): DocumentPlace | undefined {
  const at = items.findIndex((item) => item.id === id)
  const previous = items[at - 1]
  const next = items[at + 1]
  if (previous !== undefined) return { after: previous.id }
  return next === undefined ? undefined : { before: next.id }
}

/** The revision a change to the row is made on, once the changes before it are saved. An open document may be in no list. */
function revisionOf(client: QueryClient, row: Row): number {
  const session = usePipelineStore.getState().sessions[row.id]
  const open = session?.kind === 'document' ? session.confirmed : undefined
  const known = heldDocumentRow(client, row.id) ?? open ?? row
  return known.detailsRevision
}

/** Shows the new name at once; a refused name goes back to the one before (decision 6 of the server data to-do). */
export function renameDocumentOptions(client: QueryClient) {
  function show(id: string, from: string, to: string): void {
    changeDocumentLists(client, (page) => ({
      ...page,
      items: page.items.map((item) =>
        item.id === id && item.name === from ? { ...item, name: to } : item,
      ),
    }))
  }

  return mutationOptions({
    ...ONE_AT_A_TIME,
    mutationFn: ({ row, name }: Rename) =>
      updateDocument(row.id, {
        detailsRevision: revisionOf(client, row),
        name,
      }),
    onMutate: async ({ row, name }) => {
      await startDocumentListChange(client)
      const from = heldDocumentRow(client, row.id)?.name ?? row.name
      show(row.id, from, name)
      return { from }
    },
    onSuccess: (saved, { name }) => {
      const later = heldDocumentRow(client, saved.id)?.name
      putDocumentRow(client, saved)
      // A name given since is still waiting to be saved.
      if (later !== undefined && later !== name) show(saved.id, name, later)
      const store = usePipelineStore.getState()
      store.saveDetails(saved)
      store.renameUsed({ kind: 'document', id: saved.id, name: saved.name })
    },
    onError: (_error, { row, name }, shown) => {
      if (shown !== undefined) show(row.id, name, shown.from)
    },
    onSettled: () => readUnreadDocumentLists(client),
  })
}

/** Shows the document in its new place in the person's own order at once; it goes back when that is refused. */
export function moveDocumentOptions(client: QueryClient) {
  function show(row: Row, place: DocumentPlace): void {
    changeDocumentLists(client, (page, { sort }) =>
      sort === 'order'
        ? { ...page, items: [...placed(page.items, row, place)] }
        : page,
    )
  }

  return mutationOptions({
    ...ONE_AT_A_TIME,
    mutationFn: ({ row, place }: Move) =>
      updateDocument(row.id, {
        detailsRevision: revisionOf(client, row),
        place,
      }),
    onMutate: async ({ row, place }) => {
      await startDocumentListChange(client)
      let from: DocumentPlace | undefined
      changeDocumentLists(client, (page, { sort }) => {
        if (sort === 'order') from ??= placeOf(page.items, row.id)
        return page
      })
      show(heldDocumentRow(client, row.id) ?? row, place)
      return { from }
    },
    onSuccess: (saved) => {
      putDocumentRow(client, saved)
      usePipelineStore.getState().saveDetails(saved)
    },
    onError: (_error, { row }, shown) => {
      if (shown?.from === undefined) return
      show(heldDocumentRow(client, row.id) ?? row, shown.from)
    },
    onSettled: () => readUnreadDocumentLists(client),
  })
}

/** Takes the document out of the lists at once, and puts it back when it may not be deleted. */
export function deleteDocumentOptions(client: QueryClient) {
  return mutationOptions({
    ...ONE_AT_A_TIME,
    mutationFn: ({ row }: Removal) => deleteDocument(row.id),
    onMutate: async ({ row }) => {
      await startDocumentListChange(client)
      const places = new Map<string, DocumentPlace | undefined>()
      changeDocumentLists(client, (page, asked) => {
        if (!page.items.some(({ id }) => id === row.id)) return page
        places.set(JSON.stringify(asked), placeOf(page.items, row.id))
        return { ...page, items: withoutRow(page.items, row.id) }
      })
      return { places }
    },
    onSuccess: (_nothing, { row }) => {
      forgetItem(row.id)
    },
    onError: (_error, { row }, shown) => {
      changeDocumentLists(client, (page, asked) => {
        const key = JSON.stringify(asked)
        if (!shown?.places.has(key)) return page
        const place = shown.places.get(key)
        const items =
          place === undefined
            ? [...page.items, row]
            : [...placed(page.items, row, place)]
        return { ...page, items }
      })
    },
    onSettled: () => readUnreadDocumentLists(client),
  })
}
