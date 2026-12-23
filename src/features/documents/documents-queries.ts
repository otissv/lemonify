import { queryOptions } from '@tanstack/react-query'
import type { Query, QueryClient } from '@tanstack/react-query'

import { withLatestName } from '@/features/documents/document'
import type { DocumentSummary } from '@/features/documents/document'
import { documentListQuerySchema } from '@/features/documents/document-requests'
import { listDocuments } from '@/features/documents/documents-client'
import type { DocumentListQuery } from '@/features/documents/documents-client'
import type { Page } from '@/features/lists/list-query'

type Row = DocumentSummary
type RowPage = Page<Row>

/** Every list of documents this tab holds. */
const LISTS = ['documents', 'list'] as const
/** Names the changes to a document's name, its place or whether it exists, which are sent one at a time. */
export const DOCUMENT_DETAILS = ['documents', 'details'] as const

/** One page of the documents, as asked for; what is left out is what the API takes it to be. */
export function documentListQuery(asked: Partial<DocumentListQuery>) {
  const query: DocumentListQuery = documentListQuerySchema.parse(asked)
  return queryOptions({
    queryKey: [...LISTS, query] as const,
    queryFn: ({ signal }) => listDocuments(query, signal),
  })
}

function askedOf(query: Query): DocumentListQuery {
  return query.queryKey[LISTS.length] as DocumentListQuery
}

function listsHeld(client: QueryClient): ReadonlyArray<Query> {
  return client.getQueryCache().findAll({ queryKey: LISTS })
}

/** Changes every list held that has a page, with what each was asked for. */
export function changeDocumentLists(
  client: QueryClient,
  change: (page: RowPage, asked: DocumentListQuery) => RowPage,
): void {
  for (const query of listsHeld(client)) {
    const page = client.getQueryData<RowPage>(query.queryKey)
    if (page === undefined) continue
    client.setQueryData(query.queryKey, change(page, askedOf(query)))
  }
}

/** The document's row as this tab knows it, or undefined when no list holds it. */
export function heldDocumentRow(
  client: QueryClient,
  id: string,
): Row | undefined {
  let newest: Row | undefined
  for (const query of listsHeld(client)) {
    const page = client.getQueryData<RowPage>(query.queryKey)
    const row = page?.items.find((each) => each.id === id)
    if (row === undefined) continue
    if (newest === undefined || !isOlder(row, newest)) newest = row
  }
  return newest
}

function isOlder(row: Row, held: Row): boolean {
  return (
    row.detailsRevision < held.detailsRevision || row.revision < held.revision
  )
}

/** The latest of both: a rename and an edit are saved apart, so the answer to one can be behind on the other. */
function latestOf(row: Row, held: Row): Row {
  const edited = row.revision >= held.revision ? row : held
  const other = edited === row ? held : row
  const latest = withLatestName(edited, other)
  return row.updatedAt > held.updatedAt
    ? { ...latest, updatedAt: row.updatedAt }
    : { ...latest, updatedAt: held.updatedAt }
}

/** Whether the document changed last stands first. */
function isLatestFirst({ q, sort, after, before }: DocumentListQuery): boolean {
  const isStart = after === undefined && before === undefined
  return sort === 'changed' && q === '' && isStart
}

/** Whether a row that changed so may now stand elsewhere in the list, or not be in it. */
function mayMove(
  { q, sort }: DocumentListQuery,
  before: Row,
  after: Row,
): boolean {
  const renamed = before.name !== after.name
  if (q !== '') {
    return renamed || before.source?.fileName !== after.source?.fileName
  }
  if (sort === 'name') return renamed
  return sort === 'changed' && before.updatedAt !== after.updatedAt
}

/** Puts a row the server answered with in every list that has the document. A list it may stand elsewhere in is read again when it is next shown, not now. */
export function putDocumentRow(client: QueryClient, row: Row): void {
  for (const query of listsHeld(client)) {
    const page = client.getQueryData<RowPage>(query.queryKey)
    const before = page?.items.find(({ id }) => id === row.id)
    if (page === undefined || before === undefined) continue
    const after = latestOf(row, before)
    const asked = askedOf(query)
    if (isLatestFirst(asked) && after.updatedAt > before.updatedAt) {
      const others = page.items.filter(({ id }) => id !== row.id)
      client.setQueryData(query.queryKey, {
        ...page,
        items: [after, ...others],
      })
      continue
    }
    const items = page.items.map((each) => (each.id === row.id ? after : each))
    client.setQueryData(query.queryKey, { ...page, items })
    if (!mayMove(asked, before, after)) continue
    void client.invalidateQueries({
      queryKey: query.queryKey,
      exact: true,
      refetchType: 'none',
    })
  }
}

/** Adds a document just made: first in the lists that start with the newest; the others are read again. */
export function addDocumentRow(client: QueryClient, row: Row): void {
  for (const query of listsHeld(client)) {
    const page = client.getQueryData<RowPage>(query.queryKey)
    const { q, sort, limit, after, before } = askedOf(query)
    const isStart = after === undefined && before === undefined
    const isKnown = page !== undefined && isStart && q === '' && sort !== 'name'
    if (isKnown && page.items.length < limit) {
      client.setQueryData(query.queryKey, {
        ...page,
        items: [row, ...page.items],
      })
      continue
    }
    void client.invalidateQueries({ queryKey: query.queryKey, exact: true })
  }
}

/** Before a change is shown: a read that is under way would bring the old state back over it. */
export async function startDocumentListChange(
  client: QueryClient,
): Promise<void> {
  await client.cancelQueries({ queryKey: LISTS })
}

/** After a change was saved or refused: reads the lists whose reading it stopped. */
export function readUnreadDocumentLists(client: QueryClient): Promise<void> {
  return client.refetchQueries({
    queryKey: LISTS,
    type: 'active',
    predicate: ({ state }) => state.data === undefined || state.isInvalidated,
  })
}

/** The documents in the list on screen, in its order. */
export function shownDocumentRows(client: QueryClient): ReadonlyArray<Row> {
  const [page] = client
    .getQueriesData<RowPage>({ queryKey: LISTS, type: 'active' })
    .map(([, data]) => data)
  return page?.items ?? []
}

/** A document was edited somewhere else, so the lists by change are out of date. */
export function documentEdited(client: QueryClient): Promise<void> {
  return client.invalidateQueries({
    queryKey: LISTS,
    predicate: (query) => askedOf(query).sort === 'changed',
  })
}

/** Resolves when no change to the lists is being sent. */
function settled(client: QueryClient): Promise<void> {
  const isSending = (): boolean =>
    client.isMutating({ mutationKey: DOCUMENT_DETAILS }) > 0
  if (!isSending()) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = client.getMutationCache().subscribe(() => {
      if (isSending()) return
      stop()
      resolve()
    })
  })
}

/** Something else changed the documents: the lists are read again, once no change to them is still being sent, so a name being saved never goes back to the old one. */
export async function documentsChanged(client: QueryClient): Promise<void> {
  await settled(client)
  await client.invalidateQueries({ queryKey: LISTS })
}
