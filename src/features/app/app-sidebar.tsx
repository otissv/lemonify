import {
  SidebarPanelOutlet,
  useSidebarPanelShown,
} from '@/features/app/sidebar-panel'
import {
  RiArrowDownSLine,
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiDeleteBinLine,
  RiFlowChart,
  RiSearchLine,
} from '@remixicon/react'
import {
  Link,
  getRouteApi,
  useNavigate,
  useParams,
  useRouter,
  useRouterState,
} from '@tanstack/react-router'
import { useState } from 'react'

import {
  deleteWorkflow,
  renameWorkflow,
} from '@/features/workflows/workflow-functions'
import { workflowNameProblem } from '@/features/workflows/workflow'
import type { WorkflowView } from '@/server/services/workflow-service'
import { forgetItem } from '@/store/forget-item'
import {
  usePendingEditsStore,
  useShownNames,
} from '@/store/pending-edits-store'
import { AddWorkflowDialog } from '@/features/workflows/add-workflow-dialog'
import { WorkflowSidebarPreview } from '@/features/workflows/workflow-sidebar-preview'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { filterByQuery } from '@/features/app/sidebar-search'
import { DocumentList } from '@/features/app/document-list'
import { SidebarResizeHandle } from '@/features/app/sidebar-resize-handle'
import { SidebarToolbar } from '@/features/app/sidebar-toolbar'
import { DocumentNameInput } from '@/features/app/document-name-input'
import { errorMessage } from '@/lib/error-message'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { useUiStore } from '@/store/ui-store'
import { usePipelineStore, workflowSession } from '@/store/pipeline-store'

const rootRoute = getRouteApi('__root__')

function SidebarSearch({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}): React.JSX.Element {
  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    onChange(event.target.value)
  }

  return (
    <div className="relative px-2">
      <RiSearchLine
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        aria-label={label}
        placeholder={label}
        className="pl-8"
        value={value}
        onChange={handleChange}
      />
    </div>
  )
}

/** Hover is darker than the row's active background, which sits behind these buttons. */
const ROW_BUTTON_CLASS = 'group-data-[active=true]/row:hover:bg-black/25'
const WORKFLOW_DELETE_FAILED = 'The workflow could not be deleted.'
const WORKFLOW_RENAME_FAILED = 'The workflow could not be renamed.'

interface WorkflowItemProps {
  workflow: WorkflowView
  active: boolean
}

function WorkflowItem({
  workflow,
  active,
}: WorkflowItemProps): React.JSX.Element {
  const navigate = useNavigate()
  const router = useRouter()
  const confirmWorkflow = usePipelineStore((state) => state.confirmWorkflow)
  const workflows = useShownNames(rootRoute.useLoaderData().workflows)
  const startRename = usePendingEditsStore((state) => state.startRename)
  const endRename = usePendingEditsStore((state) => state.endRename)
  const expanded = useUiStore(
    (state) => state.expandedItems[workflow.id] ?? false,
  )
  const setExpanded = useUiStore((state) => state.setItemExpanded)
  const [error, setError] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)

  function handleToggle(): void {
    setExpanded(workflow.id, !expanded)
  }

  function handleStartRename(): void {
    setError(null)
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

  /**
   * Shows the new name at once and saves it; a refused name goes back to the
   * saved one (decision 10 of the browser preview to-do). A name the browser
   * can tell is not allowed (another workflow has it) is refused here.
   */
  async function handleRename(name: string): Promise<void> {
    setRenaming(false)
    const others = workflows.filter(({ id }) => id !== workflow.id)
    const problem = workflowNameProblem(name, others)
    if (problem !== null) {
      setError(problem)
      return
    }
    setError(null)
    startRename(workflow.id, name)
    try {
      const renamed = await renameWorkflow({ data: { id: workflow.id, name } })
      if (workflowSession(usePipelineStore.getState(), workflow.id)) {
        confirmWorkflow(renamed, false)
      }
      await router.invalidate()
    } catch (caught) {
      setError(errorMessage(caught, WORKFLOW_RENAME_FAILED))
    } finally {
      endRename(workflow.id, name)
    }
  }

  async function handleDelete(): Promise<void> {
    setError(null)
    try {
      await deleteWorkflow({ data: { id: workflow.id } })
      forgetItem(workflow.id)
      await router.invalidate()
      if (active) await navigate({ to: '/' })
    } catch (caught) {
      setError(errorMessage(caught, WORKFLOW_DELETE_FAILED))
    }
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
          aria-label={`${expanded ? 'Hide' : 'Show'} preview of ${workflow.name}`}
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
            name={workflow.name}
            onCommit={(name) => void handleRename(name)}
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
              <span className="truncate">{workflow.name}</span>
            </Link>
          </SidebarMenuButton>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          className={ROW_BUTTON_CLASS}
          aria-label={`Delete ${workflow.name}`}
          onClick={() => void handleDelete()}
        >
          <RiDeleteBinLine aria-hidden="true" />
        </Button>
      </div>
      {error && (
        <p role="alert" className="px-2 text-caption text-destructive">
          {error}
        </p>
      )}
      {expanded && <WorkflowSidebarPreview workflowId={workflow.id} />}
    </SidebarMenuItem>
  )
}

function WorkflowList({ query }: { query: string }): React.JSX.Element {
  const workflows = useShownNames(rootRoute.useLoaderData().workflows)
  const { id: activeId } = useParams({ strict: false })

  if (workflows.length === 0) {
    return (
      <p role="status" className="px-2 text-body-md text-muted-foreground">
        No workflows yet.
      </p>
    )
  }

  const shown = filterByQuery(workflows, query, (workflow) => [workflow.name])

  if (shown.length === 0) {
    return (
      <p role="status" className="px-2 text-body-md text-muted-foreground">
        No workflows match “{query.trim()}”.
      </p>
    )
  }

  return (
    <SidebarMenu aria-label="Workflows">
      {shown.map((workflow) => (
        <WorkflowItem
          key={workflow.id}
          workflow={workflow}
          active={workflow.id === activeId}
        />
      ))}
    </SidebarMenu>
  )
}

function WorkflowsContent(): React.JSX.Element {
  const { workflows } = rootRoute.useLoaderData()
  const [query, setQuery] = useState('')

  return (
    <>
      <SidebarGroup className="p-4">
        <AddWorkflowDialog />
      </SidebarGroup>
      <SidebarGroup className="gap-3 px-2 py-0">
        {workflows.length > 0 && (
          <SidebarSearch
            label="Search workflows"
            value={query}
            onChange={setQuery}
          />
        )}
        <WorkflowList query={query} />
      </SidebarGroup>
    </>
  )
}

/**
 * A small tab on the sidebar's outer edge that collapses it, and brings it
 * back when it is collapsed: the tab rides out with the sidebar, so it stays
 * at the edge of the window. The sidebar has no header to hold a button. A
 * document page has none: its layer toolbar holds the button instead.
 */
/** Pages with a layer toolbar beside the sidebar, which holds the sidebar's button. */
const LAYER_TOOLBAR_PATH = '/documents/'

function SidebarEdgeToggle(): React.JSX.Element {
  const { open, toggleSidebar } = useSidebar()
  const Icon = open ? RiArrowRightSLine : RiArrowLeftSLine

  return (
    <button
      type="button"
      aria-label={open ? 'Hide sidebar' : 'Show sidebar'}
      aria-expanded={open}
      className="absolute top-3 right-full flex size-8 items-center justify-center rounded-l-md border border-r-0 border-sidebar-border bg-sidebar text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
      onClick={toggleSidebar}
    >
      <Icon aria-hidden="true" className="size-4" />
    </button>
  )
}

/** The pages whose sidebar lists the documents or the workflows. */
const DOCUMENTS_PATH = '/documents/'
const WORKFLOWS_PATH = '/workflows/'

/**
 * The sidebar on the right, holding what belongs to the page shown: the
 * documents on a document's page, the workflows on a workflow's page, and on
 * any other page the panel that page puts there, or nothing.
 */
export function AppSidebar(): React.JSX.Element {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  const pagePanel = useSidebarPanelShown()
  const documents = pathname.startsWith(DOCUMENTS_PATH)
  const workflows = pathname.startsWith(WORKFLOWS_PATH)

  return (
    <Sidebar side="right" collapsible="offcanvas">
      <SidebarPanelOutlet />
      {!pagePanel && (documents || workflows) && (
        <SidebarContent className="pt-2">
          {documents ? <DocumentList /> : <WorkflowsContent />}
        </SidebarContent>
      )}
      {!pagePanel && documents && <SidebarToolbar />}
      {pathname.startsWith(LAYER_TOOLBAR_PATH) ? null : <SidebarEdgeToggle />}
      <SidebarResizeHandle />
    </Sidebar>
  )
}
