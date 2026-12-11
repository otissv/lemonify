import { RiBrushLine } from '@remixicon/react'
import { lazy } from 'react'

import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'
import { maskToolReason } from '@/features/masks/mask-tool-reason'
import { BrushOptions } from '@/features/painting/brush-options'

/** The brush: paints colour on the selected pixel layer (decision 26 of the painting to-do). */
export const BRUSH_TOOL: LayerToolDefinition = {
  id: 'brush',
  label: 'Brush',
  Icon: RiBrushLine,
  unusableReason: maskToolReason,
  Options: BrushOptions,
  Overlay: lazy(() =>
    import('@/features/painting/paint-overlay').then((module) => ({
      default: module.BrushOverlay,
    })),
  ),
}
