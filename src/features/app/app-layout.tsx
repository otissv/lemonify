import { Outlet, useRouterState } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { AppSidebar } from '@/features/app/app-sidebar'
import { useDebugFromAddress } from '@/features/app/debug-flag'
import { ImageOpenerProvider } from '@/features/app/image-opener'
import { CreateFromDialog } from '@/features/create-from/create-from-dialog'
import { NewDocumentDialog } from '@/features/documents/new-document-dialog'
import { useSavedRows } from '@/features/app/use-saved-rows'
import { KeybindingsProvider } from '@/features/keybindings/keybindings-context'
import { Page } from '@/features/keybindings/actions'
import { KeyBindings } from '@/features/keybindings/key-bindings'
import { ActivityDialog } from '@/features/activity/activity-dialog'
import { AiToolsDialog } from '@/features/ai/ai-tools-dialog'
import { AgentsDialog } from '@/features/agents/agents-dialog'
import { ApiKeysDialog } from '@/features/api-keys/api-keys-dialog'
import { CreditsDialog } from '@/features/credits/credits-dialog'
import { TextScriptDialog } from '@/features/library/text-script-dialog'
import { ShortcutsDialog } from '@/features/keybindings/shortcuts-dialog'
import { ColourRangeDialog } from '@/features/painting/colour-range-dialog'
import { SelectAndMaskDialog } from '@/features/painting/select-and-mask-dialog'
import { SelectionAmountDialog } from '@/features/painting/selection-amount-dialog'
import { AppTopBar } from '@/features/app/app-top-bar'
import { WebhooksDialog } from '@/features/webhooks/webhooks-dialog'
import { SidebarPanelProvider } from '@/features/app/sidebar-panel'
import { LiveStatus } from '@/features/realtime/live-status'
import { useRealtime } from '@/features/realtime/use-realtime'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { PREFERENCES_STORAGE_KEY, useUiStore } from '@/store/ui-store'

/** The sidebar's width for the CSS of the shadcn sidebar. */
function sidebarWidthStyle(width: number): React.CSSProperties {
  const style: Record<string, string> = { '--sidebar-width': `${width}px` }
  return style
}

/**
 * Reads the preferences kept in this browser when the shell opens, and again
 * when another tab changes them. Gives false until the sidebar has been drawn
 * once at the width they keep, so it is put there rather than animated there
 * from the default width: the transition is turned back on a frame after
 * that first frame.
 */
function usePreferencesSettled(): boolean {
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    let frame: number | undefined
    let current = true
    void useUiStore.persist.rehydrate().then(() => {
      if (!current) return
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => setSettled(true))
      })
    })
    function handleStorage(event: StorageEvent): void {
      if (event.key === PREFERENCES_STORAGE_KEY) {
        void useUiStore.persist.rehydrate()
      }
    }
    window.addEventListener('storage', handleStorage)
    return () => {
      current = false
      if (frame !== undefined) cancelAnimationFrame(frame)
      window.removeEventListener('storage', handleStorage)
    }
  }, [])

  return settled
}

/** The home page, which has no sidebar. */
const HOME_PATH = '/'

/** Pages that set up the keys for their own kind of page. */
const OWN_KEYS_PATHS = ['/documents/', '/workflows/', '/library', '/luts']

const TOP_BAR_STYLE: React.CSSProperties = {
  '--top-bar-height': '2.5rem',
} as React.CSSProperties

/**
 * The shell: the menu bar across the top of every page, and under it the page
 * beside the sidebar. The sidebar is pushed down by the bar's height, so the
 * bar spans the whole width.
 */
export function AppLayout(): React.JSX.Element {
  const sidebarOpen = useUiStore((state) => state.sidebarOpen)
  const setSidebarOpen = useUiStore((state) => state.setSidebarOpen)
  const sidebarWidth = useUiStore((state) => state.sidebarWidth)
  const sidebarResizing = useUiStore((state) => state.sidebarResizing)
  const home = useRouterState({
    select: (state) => state.location.pathname === HOME_PATH,
  })
  const ownsKeys = useRouterState({
    select: (state) =>
      OWN_KEYS_PATHS.some((path) => state.location.pathname.startsWith(path)),
  })

  useRealtime()
  useSavedRows()
  const settled = usePreferencesSettled()
  useDebugFromAddress(settled)

  return (
    <KeybindingsProvider>
      <ImageOpenerProvider>
        <SidebarPanelProvider>
          <div className="flex h-svh flex-col" style={TOP_BAR_STYLE}>
            <AppTopBar />
            <SidebarProvider
              open={sidebarOpen}
              onOpenChange={setSidebarOpen}
              style={sidebarWidthStyle(sidebarWidth)}
              data-resizing={sidebarResizing ? true : undefined}
              data-settling={settled ? undefined : true}
              className="min-h-0 flex-1 [&_[data-slot=sidebar-container]]:top-(--top-bar-height) [&_[data-slot=sidebar-container]]:h-[calc(100svh-var(--top-bar-height))] data-resizing:cursor-col-resize data-resizing:select-none data-resizing:[&_[data-slot=sidebar-container]]:transition-none data-resizing:[&_[data-slot=sidebar-gap]]:transition-none data-settling:[&_[data-slot=sidebar-container]]:transition-none data-settling:[&_[data-slot=sidebar-gap]]:transition-none"
            >
              <SidebarInset className="h-full">
                <main className="relative min-h-0 flex-1 overflow-hidden">
                  <Outlet />
                  {ownsKeys ? null : <KeyBindings page={Page.Home} />}
                  <LiveStatus />
                </main>
              </SidebarInset>
              {home ? null : <AppSidebar />}
              <ShortcutsDialog />
              <CreditsDialog />
              <TextScriptDialog />
              <ApiKeysDialog />
              <AgentsDialog />
              <WebhooksDialog />
              <ActivityDialog />
              <AiToolsDialog />
              <SelectionAmountDialog />
              <SelectAndMaskDialog />
              <ColourRangeDialog />
              <NewDocumentDialog />
              <CreateFromDialog />
            </SidebarProvider>
          </div>
        </SidebarPanelProvider>
      </ImageOpenerProvider>
    </KeybindingsProvider>
  )
}
