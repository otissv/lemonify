import { RiFocus3Line } from '@remixicon/react'
import { lazy } from 'react'

import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import { FocusToolOptions } from '@/features/portrait-focus/focus-tool-options'

export const FOCUS_TOOL_ID = 'portraitFocus'
export const NO_DEPTH_YET = 'Work out the depth first.'

/** Portrait focus's Focus tool (AI tools decision 27): clicking the picture focuses on the depth there. */
export const FOCUS_TOOL: LayerToolDefinition = {
  id: FOCUS_TOOL_ID,
  label: 'Focus',
  Icon: RiFocus3Line,
  unusableReason: (target) =>
    target.step.kind === PipelineStepKind.PortraitFocus &&
    target.step.depth === undefined
      ? NO_DEPTH_YET
      : undefined,
  Options: FocusToolOptions,
  Overlay: lazy(() =>
    import('@/features/portrait-focus/focus-overlay').then((module) => ({
      default: module.FocusOverlay,
    })),
  ),
}
