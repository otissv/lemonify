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
  RiImageLine,
  RiMoreLine,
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
import { useEffect, useState } from 'react'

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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useImageOpener } from '@/features/app/image-opener'
import { Page } from '@/features/keybindings/actions'
import { useActionContext } from '@/features/keybindings/use-action-context'
import { Input } from '@/components/ui/input'
import { sidebarTabTarget } from '@/features/app/sidebar-tab-nav'
import { filterByQuery } from '@/features/app/sidebar-search'
import type { DocumentSummary } from '@/features/documents/document'
import {
  deleteDocument,
  moveDocument,
  renameDocument,
} from '@/features/documents/document-functions'
import { SidebarResizeHandle } from '@/features/app/sidebar-resize-handle'
import { SidebarToolbar } from '@/features/app/sidebar-toolbar'
import { DocumentNameInput } from '@/features/app/document-name-input'
import { DocumentSteps } from '@/features/documents/document-steps'
import {
  droppedStep,
  isStepDragFromElsewhere,
} from '@/features/documents/step-drag'
import type { DraggedStep } from '@/features/documents/step-drag'
import { copyStepToDocument } from '@/features/pipeline/pipeline-actions'
import { errorMessage } from '@/lib/error-message'
import { placeAt } from '@/lib/place-at'
import { cn } from '@/lib/utils'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { SidebarTab, useUiStore } from '@/store/ui-store'
import {
  documentSession,
  usePipelineStore,
  workflowSession,
} from '@/store/pipeline-store'

const rootRoute = getRouteApi('__root__')
const DELETE_FAILED = 'The image could not be deleted.'
const RENAME_FAILED = 'The image could not be renamed.'
const MOVE_FAILED = 'The image could not be moved.'

const TAB_LABELS: Readonly<Record<SidebarTab, string>> = {
  [SidebarTab.Editor]: 'Editor',
  [SidebarTab.Workflow]: 'Workflow',
}

function isSidebarTab(value: string): value is SidebarTab {
  return Object.values<string>(SidebarTab).includes(value)
}

/** Hover is darker than the row's active background, which now sits behind these buttons. */
const DRAG_TYPE = 'application/x-lemonify-document'
/** How far Alt and each arrow key move a document in the list. */
const ARROW_STEPS: Readonly<Record<string, number | undefined>> = {
  ArrowUp: -1,
  ArrowDown: 1,
}

const ROW_BUTTON_CLASS = 'group-data-[active=true]/row:hover:bg-black/25'

interface DocumentItemProps {
  document: DocumentSummary
  active: boolean
  /** Where the document is in the list, or undefined when the list cannot be reordered. */
  position: { index: number; count: number } | undefined
  dragging: boolean
  onMove: (documentId: string, index: number) => void
  onDragStart: (documentId: string) => void
  onDragEnd: () => void
}

function DocumentItem({
  document,
  active,
  position,
  dragging,
  onMove,
  onDragStart,
  onDragEnd,
}: DocumentItemProps): React.JSX.Element {
  const navigate = useNavigate()
  const router = useRouter()
  const opener = useImageOpener()
  const { closeDocument } = useActionContext(Page.Document, document.id)
  const closeVisit = useUiStore((state) => state.closeVisit)
  const expanded = useUiStore(
    (state) => state.expandedItems[document.id] ?? false,
  )
  const setExpanded = useUiStore((state) => state.setItemExpanded)
  const confirmDocument = usePipelineStore((state) => state.confirmDocument)
  const startRename = usePendingEditsStore((state) => state.startRename)
  const endRename = usePendingEditsStore((state) => state.endRename)
  const [error, setError] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [stepOver, setStepOver] = useState(false)

  function handleToggle(): void {
    setExpanded(document.id, !expanded)
  }

  function handleStartRename(): void {
    setError(null)
    setRenaming(true)
  }

  function handleKey(event: React.KeyboardEvent<HTMLElement>): void {
    if (event.key === 'F2') {
      event.preventDefault()
      handleStartRename()
      return
    }
    if (!event.altKey || position === undefined) return
    const step = ARROW_STEPS[event.key]
    if (step === undefined) return
    event.preventDefault()
    const target = position.index + step
    if (target < 0 || target >= position.count) return
    onMove(document.id, target)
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
    setError(null)
    const failure = await copyStepToDocument(
      step.documentId,
      step.stepId,
      document.id,
    )
    if (failure !== undefined) setError(failure)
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
    if (droppedId === '' || position === undefined) return
    event.preventDefault()
    onMove(droppedId, position.index)
  }

  function handleCancelRename(): void {
    setRenaming(false)
  }

  /** Shows the new name at once and saves it; a refused name goes back to the saved one (decision 10 of the browser preview to-do). */
  async function handleRename(name: string): Promise<void> {
    setRenaming(false)
    setError(null)
    startRename(document.id, name)
    try {
      await renameDocument({ data: { id: document.id, name } })
      const session = documentSession(usePipelineStore.getState(), document.id)
      if (session) confirmDocument({ ...session.confirmed, name }, false)
      await router.invalidate()
    } catch (caught) {
      setError(errorMessage(caught, RENAME_FAILED))
    } finally {
      endRename(document.id, name)
    }
  }

  async function handleDelete(): Promise<void> {
    setError(null)
    try {
      await deleteDocument({ data: { id: document.id } })
      forgetItem(document.id)
      await router.invalidate()
      if (active) await navigate({ to: '/' })
    } catch (caught) {
      setError(errorMessage(caught, DELETE_FAILED))
    }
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
        draggable={position !== undefined}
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
          aria-label={`${expanded ? 'Hide' : 'Show'} steps of ${document.name}`}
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
            name={document.name}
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
              to="/documents/$id"
              params={{ id: document.id }}
              title={document.source?.fileName}
              onClick={handleToggle}
              draggable={false}
              aria-keyshortcuts={
                position === undefined ? undefined : 'Alt+ArrowUp Alt+ArrowDown'
              }
              onDoubleClick={handleStartRename}
              onKeyDown={handleKey}
            >
              <RiImageLine aria-hidden="true" />
              <span className="truncate">{document.name}</span>
            </Link>
          </SidebarMenuButton>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              className={ROW_BUTTON_CLASS}
              aria-label={`More actions for ${document.name}`}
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
      {error && (
        <p role="alert" className="px-2 text-caption text-destructive">
          {error}
        </p>
      )}
      {expanded && (
        <DocumentSteps documentId={document.id} name={document.name} />
      )}
    </SidebarMenuItem>
  )
}

/** The documents in `order`; any that it does not name, being new, come first. */
function inOrder(
  documents: ReadonlyArray<DocumentSummary>,
  order: ReadonlyArray<string> | undefined,
): ReadonlyArray<DocumentSummary> {
  if (order === undefined) return documents
  const known = documents.filter(({ id }) => order.includes(id))
  const fresh = documents.filter(({ id }) => !order.includes(id))
  const placed = order.flatMap((id) => known.find((d) => d.id === id) ?? [])
  return [...fresh, ...placed]
}

function DocumentList({ query }: { query: string }): React.JSX.Element | null {
  const { documents: saved } = rootRoute.useLoaderData()
  const named = useShownNames(saved)
  const { id: activeId } = useParams({ strict: false })
  const router = useRouter()
  const [order, setOrder] = useState<ReadonlyArray<string> | undefined>(
    undefined,
  )
  const [draggedId, setDraggedId] = useState<string | undefined>(undefined)
  const [moveError, setMoveError] = useState<string | null>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: a list read again from the server replaces the order shown while it was being saved
  useEffect(() => {
    setOrder(undefined)
  }, [saved])

  const documents = inOrder(named, order)
  if (documents.length === 0) return null
  const shown = filterByQuery(documents, query, (document) => [
    document.name,
    document.source?.fileName ?? '',
  ])
  const reorderable = query.trim() === ''

  async function handleMove(documentId: string, index: number): Promise<void> {
    setDraggedId(undefined)
    const ids = documents.map(({ id }) => id)
    const next = placeAt(ids, documentId, index)
    if (next.every((id, place) => id === ids[place])) return
    setMoveError(null)
    setOrder(next)
    try {
      await moveDocument({ data: { id: documentId, index } })
      await router.invalidate()
    } catch (caught) {
      setOrder(undefined)
      setMoveError(errorMessage(caught, MOVE_FAILED))
    }
  }

  function handleDragEnd(): void {
    setDraggedId(undefined)
  }

  if (shown.length === 0) {
    return (
      <p role="status" className="px-2 text-body-md text-muted-foreground">
        No images match “{query.trim()}”.
      </p>
    )
  }

  return (
    <>
      <SidebarMenu aria-label="Open images">
        {shown.map((document, index) => (
          <DocumentItem
            key={document.id}
            document={document}
            active={document.id === activeId}
            position={reorderable ? { index, count: shown.length } : undefined}
            dragging={draggedId === document.id}
            onMove={(id, to) => void handleMove(id, to)}
            onDragStart={setDraggedId}
            onDragEnd={handleDragEnd}
          />
        ))}
      </SidebarMenu>
      {moveError && (
        <p role="alert" className="px-2 text-caption text-destructive">
          {moveError}
        </p>
      )}
    </>
  )
}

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

function EditorTab(): React.JSX.Element {
  const { documents } = rootRoute.useLoaderData()
  const [query, setQuery] = useState('')

  return (
    <SidebarGroup className="gap-3 px-2 py-4">
      {documents.length > 0 && (
        <SidebarSearch
          label="Search images"
          value={query}
          onChange={setQuery}
        />
      )}
      <DocumentList query={query} />
    </SidebarGroup>
  )
}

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

function WorkflowTab(): React.JSX.Element {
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

export function AppSidebar(): React.JSX.Element {
  const { documents, workflows } = rootRoute.useLoaderData()
  const navigate = useNavigate()
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  const tab = useUiStore((state) => state.sidebarTab)
  const visitTrail = useUiStore((state) => state.visitTrail)
  const setTab = useUiStore((state) => state.setSidebarTab)
  const pagePanel = useSidebarPanelShown()

  useEffect(() => {
    const fromRoute = pathname.startsWith('/workflows/')
      ? SidebarTab.Workflow
      : pathname.startsWith('/documents/')
        ? SidebarTab.Editor
        : undefined
    if (fromRoute !== undefined && fromRoute !== tab) setTab(fromRoute)
  }, [pathname, tab, setTab])

  function handleTabChange(value: string): void {
    if (!isSidebarTab(value) || value === tab) return
    setTab(value)
    const target = sidebarTabTarget(value, visitTrail, documents, workflows)
    if (target.kind === 'home') {
      void navigate({ to: '/' })
      return
    }
    if (target.kind === 'document') {
      void navigate({ to: '/documents/$id', params: { id: target.id } })
      return
    }
    void navigate({ to: '/workflows/$id', params: { id: target.id } })
  }

  return (
    <Sidebar side="right" collapsible="offcanvas">
      <SidebarPanelOutlet />
      {pagePanel ? null : (
        <Tabs
          value={tab}
          onValueChange={handleTabChange}
          className="min-h-0 flex-1 gap-0"
        >
          <div className="flex h-16 shrink-0 items-center px-4">
            <TabsList className="w-full">
              {Object.values(SidebarTab).map((value) => (
                <TabsTrigger key={value} value={value}>
                  {TAB_LABELS[value]}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <SidebarContent>
            <TabsContent value={SidebarTab.Editor}>
              <EditorTab />
            </TabsContent>
            <TabsContent value={SidebarTab.Workflow}>
              <WorkflowTab />
            </TabsContent>
          </SidebarContent>
        </Tabs>
      )}
      {!pagePanel && tab === SidebarTab.Editor && <SidebarToolbar />}
      {pathname.startsWith(LAYER_TOOLBAR_PATH) ? null : <SidebarEdgeToggle />}
      <SidebarResizeHandle />
    </Sidebar>
  )
}
