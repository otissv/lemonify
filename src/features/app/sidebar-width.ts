/** The sidebar's width in pixels when it has never been resized (shadcn's 16rem). */
export const DEFAULT_SIDEBAR_WIDTH = 256
export const MIN_SIDEBAR_WIDTH = 200
export const MAX_SIDEBAR_WIDTH = 560
/** How far one arrow key press moves the sidebar's edge. */
export const SIDEBAR_WIDTH_STEP = 16
/** How far the pointer must move before a press on the edge is a drag, not a click. */
export const SIDEBAR_DRAG_THRESHOLD = 3

/** A width the sidebar can have: whole pixels between the smallest and the largest. */
export function clampSidebarWidth(width: number): number {
  if (Number.isNaN(width)) return DEFAULT_SIDEBAR_WIDTH
  return Math.min(
    MAX_SIDEBAR_WIDTH,
    Math.max(MIN_SIDEBAR_WIDTH, Math.round(width)),
  )
}

/** The width after dragging the sidebar's left edge from `startX` to `x`; the sidebar is on the right, so moving left widens it. */
export function draggedSidebarWidth(
  startWidth: number,
  startX: number,
  x: number,
): number {
  return clampSidebarWidth(startWidth + (startX - x))
}

/** The width after a key press on the edge, or undefined for a key that does not resize. */
export function keyedSidebarWidth(
  width: number,
  key: string,
): number | undefined {
  switch (key) {
    case 'ArrowLeft':
      return clampSidebarWidth(width + SIDEBAR_WIDTH_STEP)
    case 'ArrowRight':
      return clampSidebarWidth(width - SIDEBAR_WIDTH_STEP)
    case 'Home':
      return MIN_SIDEBAR_WIDTH
    case 'End':
      return MAX_SIDEBAR_WIDTH
    default:
      return undefined
  }
}
