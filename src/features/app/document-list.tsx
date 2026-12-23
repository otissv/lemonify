import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useParams } from '@tanstack/react-router'
import { useState } from 'react'

import { SidebarMenu } from '@/components/ui/sidebar'
import { DocumentItem } from '@/features/app/document-item'
import { OpenNow, SidebarList } from '@/features/app/sidebar-list'
import { summaryOf } from '@/features/documents/document'
import type {
  DocumentPlace,
  DocumentSummary,
} from '@/features/documents/document'
import {
  DOCUMENT_LIST,
  DOCUMENT_SORT_NAMES,
} from '@/features/documents/document-list-options'
import {
  deleteDocumentOptions,
  moveDocumentOptions,
} from '@/features/documents/document-mutations'
import { documentListQuery } from '@/features/documents/documents-queries'
import { useListParams } from '@/features/lists/use-list-params'
import { errorMessage } from '@/lib/error-message'
import { usePipelineStore } from '@/store/pipeline-store'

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
    <OpenNow>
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
    </OpenNow>
  )
}

/** The person's documents in the sidebar. */
export function DocumentList(): React.JSX.Element {
  const controls = useListParams(DOCUMENT_LIST)
  const { q = '', sort, after, before } = controls.params
  const result = useQuery({
    ...documentListQuery({ q, sort, after, before }),
    placeholderData: keepPreviousData,
  })
  const removal = useMutation(deleteDocumentOptions(useQueryClient()))
  const rows = result.data?.items ?? NO_ROWS

  function handleDelete(row: DocumentSummary): void {
    removal.mutate({ row })
  }

  return (
    <SidebarList
      plural="images"
      sortNames={DOCUMENT_SORT_NAMES}
      controls={controls}
      result={result}
    >
      {!result.isPending && (
        <OpenDocument listed={rows} onDelete={handleDelete} />
      )}
      {rows.length > 0 && (
        <DocumentRows
          documents={rows}
          movable={sort === 'order' && q.trim() === ''}
          onDelete={handleDelete}
        />
      )}
      {removal.error && (
        <p role="alert" className="px-2 text-caption text-destructive">
          {errorMessage(removal.error, DELETE_FAILED)}
        </p>
      )}
    </SidebarList>
  )
}
