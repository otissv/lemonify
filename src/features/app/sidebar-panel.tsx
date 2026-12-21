import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { createPortal } from 'react-dom'

interface SidebarPanelState {
  /** Where a page's panel is drawn in the sidebar; none until the sidebar is drawn. */
  target: HTMLElement | null
  setTarget: (target: HTMLElement | null) => void
  /** How many panels pages have put in the sidebar now. */
  claims: number
  claim: () => () => void
}

const SidebarPanelContext = createContext<SidebarPanelState | null>(null)

function useSidebarPanelState(): SidebarPanelState {
  const state = use(SidebarPanelContext)
  if (state === null)
    throw new Error('A sidebar panel needs a SidebarPanelProvider around it.')
  return state
}

/** Lets a page put its own panel in the sidebar in place of the sidebar's tabs. */
export function SidebarPanelProvider({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const [target, setTarget] = useState<HTMLElement | null>(null)
  const [claims, setClaims] = useState(0)
  const claim = useCallback(() => {
    setClaims((count) => count + 1)
    return () => setClaims((count) => count - 1)
  }, [])
  const state = useMemo<SidebarPanelState>(
    () => ({ target, setTarget, claims, claim }),
    [target, claims, claim],
  )
  return <SidebarPanelContext value={state}>{children}</SidebarPanelContext>
}

/** Whether a page shows its own panel in the sidebar now. */
export function useSidebarPanelShown(): boolean {
  return useSidebarPanelState().claims > 0
}

/** The place in the sidebar where a page's panel is drawn. */
export function SidebarPanelOutlet(): React.JSX.Element {
  const { setTarget, claims } = useSidebarPanelState()
  return (
    <div
      ref={setTarget}
      hidden={claims === 0}
      className="flex min-h-0 flex-1 flex-col"
    />
  )
}

/** A page's own panel, drawn in the sidebar for as long as the page is shown. */
export function SidebarPanel({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element | null {
  const { target, claim } = useSidebarPanelState()
  useEffect(() => claim(), [claim])
  if (target === null) return null
  return createPortal(
    <section aria-label={label} className="flex min-h-0 flex-1 flex-col">
      <h2 className="flex h-16 shrink-0 items-center px-4 text-title-sm">
        {label}
      </h2>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </section>,
    target,
  )
}
