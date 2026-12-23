import { RiArrowLeftSLine, RiArrowRightSLine } from '@remixicon/react'
import { useRouterState } from '@tanstack/react-router'

import { Sidebar, SidebarContent, useSidebar } from '@/components/ui/sidebar'
import { DocumentList } from '@/features/app/document-list'
import {
  SidebarPanelOutlet,
  useSidebarPanelShown,
} from '@/features/app/sidebar-panel'
import { SidebarResizeHandle } from '@/features/app/sidebar-resize-handle'
import { SidebarToolbar } from '@/features/app/sidebar-toolbar'
import { WorkflowList } from '@/features/app/workflow-list'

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
          {documents ? <DocumentList /> : <WorkflowList />}
        </SidebarContent>
      )}
      {!pagePanel && documents && <SidebarToolbar />}
      {pathname.startsWith(LAYER_TOOLBAR_PATH) ? null : <SidebarEdgeToggle />}
      <SidebarResizeHandle />
    </Sidebar>
  )
}
