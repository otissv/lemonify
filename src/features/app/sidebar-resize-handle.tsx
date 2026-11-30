import { useRef } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'

import { useSidebar } from '@/components/ui/sidebar'
import {
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  SIDEBAR_DRAG_THRESHOLD,
  draggedSidebarWidth,
  keyedSidebarWidth,
} from '@/features/app/sidebar-width'
import { useUiStore } from '@/store/ui-store'

interface Drag {
  pointerId: number
  startX: number
  startWidth: number
  moved: boolean
}

/**
 * The sidebar's left edge: drag it, or use the arrow keys, to change the
 * sidebar's width; click it to hide the sidebar, and to bring it back when
 * hidden. Hidden, it only shows the sidebar again.
 */
export function SidebarResizeHandle(): React.JSX.Element {
  const { open, toggleSidebar } = useSidebar()
  const width = useUiStore((state) => state.sidebarWidth)
  const setWidth = useUiStore((state) => state.setSidebarWidth)
  const setResizing = useUiStore((state) => state.setSidebarResizing)
  const drag = useRef<Drag | undefined>(undefined)
  const justDragged = useRef(false)

  function handlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    if (!open || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: width,
      moved: false,
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>): void {
    const current = drag.current
    if (current === undefined || current.pointerId !== event.pointerId) return
    const distance = Math.abs(event.clientX - current.startX)
    if (!current.moved && distance < SIDEBAR_DRAG_THRESHOLD) return
    if (!current.moved) setResizing(true)
    current.moved = true
    setWidth(
      draggedSidebarWidth(current.startWidth, current.startX, event.clientX),
    )
  }

  function endDrag(): void {
    justDragged.current = drag.current?.moved ?? false
    drag.current = undefined
    setResizing(false)
  }

  function handleClick(): void {
    if (justDragged.current) {
      justDragged.current = false
      return
    }
    toggleSidebar()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const next = keyedSidebarWidth(width, event.key)
    if (next === undefined) return
    event.preventDefault()
    setWidth(next)
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable window splitter with a value, which an <hr> cannot be
    <div
      data-slot="sidebar-resize-handle"
      role="separator"
      aria-label="Resize sidebar"
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={MIN_SIDEBAR_WIDTH}
      aria-valuemax={MAX_SIDEBAR_WIDTH}
      aria-hidden={open ? undefined : true}
      tabIndex={open ? 0 : -1}
      title={open ? 'Drag to resize, click to hide' : 'Show sidebar'}
      className="absolute inset-y-0 -left-2 z-20 hidden w-4 touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] hover:after:bg-sidebar-border focus-visible:after:bg-ring sm:flex in-data-[state=expanded]:cursor-col-resize in-data-[state=collapsed]:cursor-w-resize"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    />
  )
}
