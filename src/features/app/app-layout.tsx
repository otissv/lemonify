import { Outlet, useRouterState } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { AppSidebar } from '@/features/app/app-sidebar'
import { useDebugFromAddress } from '@/features/app/debug-flag'
import { ImageOpenerProvider } from '@/features/app/image-opener'
import { CreateFromDialog } from '@/features/create-from/create-from-dialog'
import { NewDocumentDialog } from '@/features/documents/new-document-dialog'
import { KeybindingsProvider } from '@/features/keybindings/keybindings-context'
import { Page } from '@/features/keybindings/actions'
import { KeyBindings } from '@/features/keybindings/key-bindings'
import { AiToolsDialog } from '@/features/ai/ai-tools-dialog'
import { CreditsDialog } from '@/features/credits/credits-dialog'
import { TextScriptDialog } from '@/features/library/text-script-dialog'
import { ShortcutsDialog } from '@/features/keybindings/shortcuts-dialog'
import { ColourRangeDialog } from '@/features/painting/colour-range-dialog'
import { SelectAndMaskDialog } from '@/features/painting/select-and-mask-dialog'
import { SelectionAmountDialog } from '@/features/painting/selection-amount-dialog'
import { MenuPanel } from '@/features/app/menu-panel'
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

/** Pages that bring their own floating panel. */
const PANEL_PATHS = ['/documents/', '/workflows/', '/library', '/luts']

/**
 * The shell has no header: everything the header held lives in the menu of the
 * floating panel, so the page fills the whole area. A document page and a workflow
 * page bring their own panel; every other page gets one holding just the menu.
 */
export function AppLayout(): React.JSX.Element {
  const sidebarOpen = useUiStore((state) => state.sidebarOpen)
  const setSidebarOpen = useUiStore((state) => state.setSidebarOpen)
  const sidebarWidth = useUiStore((state) => state.sidebarWidth)
  const sidebarResizing = useUiStore((state) => state.sidebarResizing)
  const ownsPanel = useRouterState({
    select: (state) =>
      PANEL_PATHS.some((path) => state.location.pathname.startsWith(path)),
  })

  useRealtime()
  const settled = usePreferencesSettled()
  useDebugFromAddress(settled)

  return (
    <KeybindingsProvider>
      <ImageOpenerProvider>
        <SidebarPanelProvider>
          <SidebarProvider
            open={sidebarOpen}
            onOpenChange={setSidebarOpen}
            style={sidebarWidthStyle(sidebarWidth)}
            data-resizing={sidebarResizing ? true : undefined}
            data-settling={settled ? undefined : true}
            className="data-resizing:cursor-col-resize data-resizing:select-none data-resizing:[&_[data-slot=sidebar-container]]:transition-none data-resizing:[&_[data-slot=sidebar-gap]]:transition-none data-settling:[&_[data-slot=sidebar-container]]:transition-none data-settling:[&_[data-slot=sidebar-gap]]:transition-none"
          >
            <SidebarInset className="h-svh">
              <main className="relative min-h-0 flex-1 overflow-hidden">
                <Outlet />
                {ownsPanel ? null : <MenuPanel />}
                {ownsPanel ? null : <KeyBindings page={Page.Home} />}
                <LiveStatus />
              </main>
            </SidebarInset>
            <AppSidebar />
            <ShortcutsDialog />
            <CreditsDialog />
            <TextScriptDialog />
            <AiToolsDialog />
            <SelectionAmountDialog />
            <SelectAndMaskDialog />
            <ColourRangeDialog />
            <NewDocumentDialog />
            <CreateFromDialog />
          </SidebarProvider>
        </SidebarPanelProvider>
      </ImageOpenerProvider>
    </KeybindingsProvider>
  )
}
