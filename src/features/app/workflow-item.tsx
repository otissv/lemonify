import {
  RiArrowDownSLine,
  RiArrowRightSLine,
  RiDeleteBinLine,
  RiFlowChart,
} from '@remixicon/react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { DocumentNameInput } from '@/features/app/document-name-input'
import { useShowItem } from '@/features/app/use-show-item'
import { renameWorkflowOptions } from '@/features/workflows/workflow-mutations'
import { WorkflowSidebarPreview } from '@/features/workflows/workflow-sidebar-preview'
import type { WorkflowSummary } from '@/features/workflows/workflow-view'
import { errorMessage } from '@/lib/error-message'
import { useUiStore } from '@/store/ui-store'

const RENAME_FAILED = 'The workflow could not be renamed.'
/** Hover is darker than the row's active background, which sits behind these buttons. */
const ROW_BUTTON_CLASS = 'group-data-[active=true]/row:hover:bg-black/25'

interface WorkflowItemProps {
  workflow: WorkflowSummary
  active: boolean
  /** The workflow shown in its place when it is deleted while open; home when there is none. */
  neighbourId: string | undefined
  /** Deletes the workflow. The row is gone while that is asked, so the list says why when it is refused. */
  onDelete: (workflow: WorkflowSummary) => void
}

/** A workflow in the sidebar: its name to open it, its picture, and what can be done with it. */
export function WorkflowItem({
  workflow,
  active,
  neighbourId,
  onDelete,
}: WorkflowItemProps): React.JSX.Element {
  const showItem = useShowItem()
  const rename = useMutation(renameWorkflowOptions(useQueryClient()))
  const expanded = useUiStore(
    (state) => state.expandedItems[workflow.id] ?? false,
  )
  const setExpanded = useUiStore((state) => state.setItemExpanded)
  const [renaming, setRenaming] = useState(false)
  /** A row outside the lists hears of its new name only once it is saved. */
  const name = rename.isPending ? rename.variables.name : workflow.name

  function handleToggle(): void {
    setExpanded(workflow.id, !expanded)
  }

  function handleStartRename(): void {
    rename.reset()
    setRenaming(true)
  }

  function handleKey(event: React.KeyboardEvent<HTMLElement>): void {
    if (event.key !== 'F2') return
    event.preventDefault()
    handleStartRename()
  }

  function handleCancelRename(): void {
    setRenaming(false)
  }

  function handleRename(newName: string): void {
    setRenaming(false)
    rename.mutate({ row: workflow, name: newName })
  }

  /** Leaves before deleting, so this tab is not on the page when the deletion's live update arrives. */
  async function handleDelete(): Promise<void> {
    if (active) {
      await showItem(
        neighbourId === undefined
          ? undefined
          : { kind: 'workflow', id: neighbourId },
      )
    }
    onDelete(workflow)
  }

  function handleDeleteClick(): void {
    void handleDelete()
  }

  return (
    <SidebarMenuItem>
      <div
        data-active={active}
        className="group/row flex items-center gap-1 rounded-md data-[active=true]:bg-sidebar-accent"
      >
        <Button
          variant="ghost"
          size="icon-xs"
          className={ROW_BUTTON_CLASS}
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Hide' : 'Show'} preview of ${name}`}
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
              to="/workflows/$id"
              params={{ id: workflow.id }}
              onClick={handleToggle}
              onDoubleClick={handleStartRename}
              onKeyDown={handleKey}
            >
              <RiFlowChart aria-hidden="true" />
              <span className="truncate">{name}</span>
            </Link>
          </SidebarMenuButton>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          className={ROW_BUTTON_CLASS}
          aria-label={`Delete ${name}`}
          onClick={handleDeleteClick}
        >
          <RiDeleteBinLine aria-hidden="true" />
        </Button>
      </div>
      {rename.error && (
        <p role="alert" className="px-2 text-caption text-destructive">
          {errorMessage(rename.error, RENAME_FAILED)}
        </p>
      )}
      {expanded && <WorkflowSidebarPreview workflowId={workflow.id} />}
    </SidebarMenuItem>
  )
}
