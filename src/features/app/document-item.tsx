import {
  RiArrowDownSLine,
  RiArrowRightSLine,
  RiDeleteBinLine,
  RiImageLine,
  RiMoreLine,
} from '@remixicon/react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { DocumentNameInput } from '@/features/app/document-name-input'
import { useImageOpener } from '@/features/app/image-opener'
import { useShowItem } from '@/features/app/use-show-item'
import type { DocumentSummary } from '@/features/documents/document'
import { renameDocumentOptions } from '@/features/documents/document-mutations'
import type { DocumentPlace } from '@/features/documents/document-mutations'
import { DocumentSteps } from '@/features/documents/document-steps'
import {
  droppedStep,
  isStepDragFromElsewhere,
} from '@/features/documents/step-drag'
import type { DraggedStep } from '@/features/documents/step-drag'
import { Page } from '@/features/keybindings/actions'
import { useActionContext } from '@/features/keybindings/use-action-context'
import { copyStepToDocument } from '@/features/pipeline/pipeline-actions'
import { errorMessage } from '@/lib/error-message'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/store/ui-store'

const RENAME_FAILED = 'The image could not be renamed.'
const DRAG_TYPE = 'application/x-lemonify-document'
/** Hover is darker than the row's active background, which now sits behind these buttons. */
const ROW_BUTTON_CLASS = 'group-data-[active=true]/row:hover:bg-black/25'

/** The documents just before and after one in the list. */
export type Neighbours = { previous?: string; next?: string }

interface DocumentItemProps {
  document: DocumentSummary
  active: boolean
  neighbours: Neighbours
  /** Whether the list is in the person's own order, which can be changed. */
  movable: boolean
  dragging: boolean
  onMove: (document: DocumentSummary, place: DocumentPlace) => void
  /** Another document of the list was dropped on this one. */
  onDropOn: (droppedId: string) => void
  onDragStart: (documentId: string) => void
  onDragEnd: () => void
  /** Deletes the document. The row is gone while that is asked, so the list says why when it is refused. */
  onDelete: (document: DocumentSummary) => void
}

/** A document in the sidebar: its name to open it, its steps, and what can be done with it. */
export function DocumentItem({
  document,
  active,
  neighbours,
  movable,
  dragging,
  onMove,
  onDropOn,
  onDragStart,
  onDragEnd,
  onDelete,
}: DocumentItemProps): React.JSX.Element {
  const client = useQueryClient()
  const showItem = useShowItem()
  const opener = useImageOpener()
  const rename = useMutation(renameDocumentOptions(client))
  const { closeDocument } = useActionContext(Page.Document, document.id)
  const closeVisit = useUiStore((state) => state.closeVisit)
  const expanded = useUiStore(
    (state) => state.expandedItems[document.id] ?? false,
  )
  const setExpanded = useUiStore((state) => state.setItemExpanded)
  const [copyError, setCopyError] = useState<string | undefined>(undefined)
  const [renaming, setRenaming] = useState(false)
  /** A row outside the lists hears of its new name only once it is saved. */
  const name = rename.isPending ? rename.variables.name : document.name
  const [stepOver, setStepOver] = useState(false)

  function handleToggle(): void {
    setExpanded(document.id, !expanded)
  }

  function forgetProblems(): void {
    setCopyError(undefined)
    rename.reset()
  }

  function handleStartRename(): void {
    forgetProblems()
    setRenaming(true)
  }

  function handleKey(event: React.KeyboardEvent<HTMLElement>): void {
    if (event.key === 'F2') {
      event.preventDefault()
      handleStartRename()
      return
    }
    if (!event.altKey || !movable) return
    const { previous, next } = neighbours
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (previous !== undefined) onMove(document, { before: previous })
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (next !== undefined) onMove(document, { after: next })
    }
  }

  function handleDragStart(event: React.DragEvent<HTMLDivElement>): void {
    event.dataTransfer.setData(DRAG_TYPE, document.id)
    event.dataTransfer.effectAllowed = 'move'
    onDragStart(document.id)
  }

  function handleDragOver(event: React.DragEvent<HTMLLIElement>): void {
    if (isStepDragFromElsewhere(event.dataTransfer, document.id)) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      setStepOver(true)
      return
    }
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }

  function handleDragLeave(event: React.DragEvent<HTMLLIElement>): void {
    const next = event.relatedTarget
    if (next instanceof Node && event.currentTarget.contains(next)) return
    setStepOver(false)
  }

  async function handleCopyStep(step: DraggedStep): Promise<void> {
    forgetProblems()
    const failure = await copyStepToDocument(
      step.documentId,
      step.stepId,
      document.id,
    )
    setCopyError(failure)
  }

  function handleDrop(event: React.DragEvent<HTMLLIElement>): void {
    setStepOver(false)
    const step = droppedStep(event.dataTransfer)
    if (step !== undefined) {
      if (step.documentId === document.id) return
      event.preventDefault()
      void handleCopyStep(step)
      return
    }
    const droppedId = event.dataTransfer.getData(DRAG_TYPE)
    if (droppedId === '' || !movable) return
    event.preventDefault()
    onDropOn(droppedId)
  }

  function handleCancelRename(): void {
    setRenaming(false)
  }

  function handleRename(newName: string): void {
    setRenaming(false)
    forgetProblems()
    rename.mutate({ row: document, name: newName })
  }

  async function handleDelete(): Promise<void> {
    forgetProblems()
    if (active) await leaveDeleted()
    onDelete(document)
  }

  /** Leaves before deleting, so this tab is not on the page when the deletion's live update arrives. */
  function leaveDeleted(): Promise<void> {
    const id = neighbours.next ?? neighbours.previous
    return showItem(id === undefined ? undefined : { kind: 'document', id })
  }

  function handleDeleteSelect(): void {
    void handleDelete()
  }

  function handleExport(): void {
    void opener.exportDocument(document.id)
  }

  function handleClose(): void {
    if (active) closeDocument(document.id)
    else closeVisit(document.id)
  }

  const problem =
    copyError ?? (rename.error && errorMessage(rename.error, RENAME_FAILED))

  return (
    <SidebarMenuItem
      data-drop-target={stepOver}
      className={cn(stepOver && 'rounded-md ring-2 ring-primary')}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Only the row is dragged, not the whole item: the steps listed under it are draggable themselves, and the browser would drag the item instead of the step. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a drag source only; the keyboard reorders with Alt and the arrow keys */}
      <div
        data-active={active}
        draggable={movable}
        className={cn(
          'group/row flex items-center gap-1 rounded-md data-[active=true]:bg-sidebar-accent',
          dragging && 'opacity-50',
        )}
        onDragStart={handleDragStart}
        onDragEnd={onDragEnd}
      >
        <Button
          variant="ghost"
          size="icon-xs"
          className={ROW_BUTTON_CLASS}
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Hide' : 'Show'} steps of ${name}`}
          onClick={handleToggle}
        >
          {expanded ? (
            <RiArrowDownSLine aria-hidden="true" />
          ) : (
            <RiArrowRightSLine aria-hidden="true" />
          )}
        </Button>
        {renaming ? (
          <DocumentNameInput
            name={name}
            onCommit={handleRename}
            onCancel={handleCancelRename}
          />
        ) : (
          <SidebarMenuButton
            asChild
            isActive={active}
            className="flex-1 text-foreground hover:text-foreground data-[active=true]:bg-transparent"
          >
            <Link
              to="/documents/$id"
              params={{ id: document.id }}
              title={document.source?.fileName}
              onClick={handleToggle}
              draggable={false}
              aria-keyshortcuts={
                movable ? 'Alt+ArrowUp Alt+ArrowDown' : undefined
              }
              onDoubleClick={handleStartRename}
              onKeyDown={handleKey}
            >
              <RiImageLine aria-hidden="true" />
              <span className="truncate">{name}</span>
            </Link>
          </SidebarMenuButton>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              className={ROW_BUTTON_CLASS}
              aria-label={`More actions for ${name}`}
            >
              <RiMoreLine aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={handleExport}>
              Export document…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={handleClose}>
              Close document
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={handleDeleteSelect}
            >
              <RiDeleteBinLine aria-hidden="true" className="size-4" />
              Delete document
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {problem && (
        <p role="alert" className="px-2 text-caption text-destructive">
          {problem}
        </p>
      )}
      {expanded && <DocumentSteps documentId={document.id} name={name} />}
    </SidebarMenuItem>
  )
}
