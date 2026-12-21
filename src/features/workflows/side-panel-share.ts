/** The share of a workflow page's width, from 0 to 1, that the panel beside the diagram takes when it has never been resized. */
export const DEFAULT_WORKFLOW_SIDE_PANEL_SHARE = 0.5
export const MIN_WORKFLOW_SIDE_PANEL_SHARE = 0.2
export const MAX_WORKFLOW_SIDE_PANEL_SHARE = 0.8

/** A share the panel can have: between the smallest and the largest, or the default for a share that is not a number. */
export function clampSidePanelShare(share: number): number {
  if (Number.isNaN(share)) return DEFAULT_WORKFLOW_SIDE_PANEL_SHARE
  return Math.min(
    MAX_WORKFLOW_SIDE_PANEL_SHARE,
    Math.max(MIN_WORKFLOW_SIDE_PANEL_SHARE, share),
  )
}
