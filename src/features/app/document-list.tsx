import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useParams } from '@tanstack/react-router'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { SidebarGroup, SidebarMenu } from '@/components/ui/sidebar'
import { Skeleton } from '@/components/ui/skeleton'
import { DocumentItem } from '@/features/app/document-item'
import { summaryOf } from '@/features/documents/document'
import type { DocumentSummary } from '@/features/documents/document'
import {
  DOCUMENT_LIST,
  DOCUMENT_SORT_NAMES,
} from '@/features/documents/document-list-options'
import {
  deleteDocumentOptions,
  moveDocumentOptions,
} from '@/features/documents/document-mutations'
import type { DocumentPlace } from '@/features/documents/document-mutations'
import { documentListQuery } from '@/features/documents/documents-queries'
import { ListPager } from '@/features/lists/list-pager'
import { ListSearch } from '@/features/lists/list-search'
import { ListSort } from '@/features/lists/list-sort'
import { useListParams } from '@/features/lists/use-list-params'
import { errorMessage } from '@/lib/error-message'
import { usePipelineStore } from '@/store/pipeline-store'

const LOAD_FAILED = 'Your images could not be loaded.'
const DELETE_FAILED = 'The image could not be deleted.'
const MOVE_FAILED = 'The image could not be moved.'
const NO_ROWS: ReadonlyArray<DocumentSummary> = []

interface DocumentRowsProps {
  documents: ReadonlyArray<DocumentSummary>
  /** Whether the rows are in the person's own order, which can be changed. */
  movable: boolean
  onDelete: (document: DocumentSummary) => void
}

/** The documents of one page, which the person can put in an order of their own. */
function DocumentRows({
  documents,
  movable,
  onDelete,
}: DocumentRowsProps): React.JSX.Element {
  const { id: activeId } = useParams({ strict: false })
  const move = useMutation(moveDocumentOptions(useQueryClient()))
  const [draggedId, setDraggedId] = useState<string | undefined>(undefined)

  function handleMove(row: DocumentSummary, place: DocumentPlace): void {
    move.mutate({ row, place })
  }

  /** Puts the dropped document where the one it was dropped on is. */
  function handleDropOn(droppedId: string, target: number): void {
    setDraggedId(undefined)
    const from = documents.findIndex(({ id }) => id === droppedId)
    const row = documents[from]
    const onto = documents[target]
    if (row === undefined || onto === undefined || from === target) return
    handleMove(row, from < target ? { after: onto.id } : { before: onto.id })
  }

  function handleDragEnd(): void {
    setDraggedId(undefined)
  }

  return (
    <>
      <SidebarMenu aria-label="Open images">
        {documents.map((document, index) => (
          <DocumentItem
            key={document.id}
            document={document}
            active={document.id === activeId}
            neighbours={{
              previous: documents[index - 1]?.id,
              next: documents[index + 1]?.id,
            }}
            movable={movable}
            dragging={draggedId === document.id}
            onMove={handleMove}
            onDropOn={(droppedId) => {
              handleDropOn(droppedId, index)
            }}
            onDragStart={setDraggedId}
            onDragEnd={handleDragEnd}
            onDelete={onDelete}
          />
        ))}
      </SidebarMenu>
      {move.error && (
        <p role="alert" className="px-2 text-caption text-destructive">
          {errorMessage(move.error, MOVE_FAILED)}
        </p>
      )}
    </>
  )
}

function keepOrder(): void {}

interface OpenDocumentProps {
  listed: ReadonlyArray<DocumentSummary>
  onDelete: (document: DocumentSummary) => void
}

/** The document on screen when the rows beside it leave it out, on another page or by a search, so its steps are always at hand. */
function OpenDocument({
  listed,
  onDelete,
}: OpenDocumentProps): React.JSX.Element | null {
  const { id = '' } = useParams({ strict: false })
  const view = usePipelineStore(({ sessions }) => {
    const session = sessions[id]
    return session?.kind === 'document' ? session.confirmed : undefined
  })
  if (view === undefined || listed.some((row) => row.id === id)) return null
  return (
    <section aria-label="Open now" className="flex flex-col gap-1">
      <h3 className="px-2 text-caption text-muted-foreground">Open now</h3>
      <SidebarMenu aria-label="Image open now">
        <DocumentItem
          key={id}
          document={summaryOf(view)}
          active
          neighbours={{ next: listed[0]?.id }}
          movable={false}
          dragging={false}
          onMove={keepOrder}
          onDropOn={keepOrder}
          onDragStart={keepOrder}
          onDragEnd={keepOrder}
          onDelete={onDelete}
        />
      </SidebarMenu>
    </section>
  )
}

/** The person's documents in the sidebar, a page at a time, searched and sorted as the address says. */
export function DocumentList(): React.JSX.Element {
  const { params, setSearch, setSort, goTo } = useListParams(DOCUMENT_LIST)
  const { q = '', sort, after, before } = params
  const { data, error, isPending } = useQuery({
    ...documentListQuery({ q, sort, after, before }),
    placeholderData: keepPreviousData,
  })
  const removal = useMutation(deleteDocumentOptions(useQueryClient()))
  const isSearch = q.trim() !== ''
  const isFirstPage = after === undefined && before === undefined
  const isEmpty = data?.items.length === 0

  function handleDelete(row: DocumentSummary): void {
    removal.mutate({ row })
  }

  function handleFirstPage(): void {
    goTo({})
  }

  if (isEmpty && !isSearch && isFirstPage) {
    return <SidebarGroup className="px-2 py-4" />
  }

  return (
    <SidebarGroup className="gap-3 px-2 py-4">
      <div className="flex flex-col gap-2 px-2">
        <ListSearch label="Search images" value={q} onSearch={setSearch} />
        <ListSort
          label="Sort images"
          value={sort}
          names={DOCUMENT_SORT_NAMES}
          onSort={setSort}
        />
      </div>
      {isPending && <Skeleton aria-hidden="true" className="mx-2 h-8" />}
      {error && (
        <p role="alert" className="px-2 text-body-md text-destructive">
          {errorMessage(error, LOAD_FAILED)}
        </p>
      )}
      {!isPending && (
        <OpenDocument listed={data?.items ?? NO_ROWS} onDelete={handleDelete} />
      )}
      {isEmpty && (
        <p role="status" className="px-2 text-body-md text-muted-foreground">
          {isSearch
            ? `No images match “${q.trim()}”.`
            : 'There are no images on this page.'}
        </p>
      )}
      {data && !isEmpty && (
        <DocumentRows
          documents={data.items}
          movable={sort === 'order' && !isSearch}
          onDelete={handleDelete}
        />
      )}
      {removal.error && (
        <p role="alert" className="px-2 text-caption text-destructive">
          {errorMessage(removal.error, DELETE_FAILED)}
        </p>
      )}
      {data && <ListPager label="Pages of images" page={data} onGoTo={goTo} />}
      {!isFirstPage && (error || isEmpty) && (
        <Button variant="secondary" size="sm" onClick={handleFirstPage}>
          Show the first page
        </Button>
      )}
    </SidebarGroup>
  )
}
