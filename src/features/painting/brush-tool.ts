import { RiBrushLine } from '@remixicon/react'
import { lazy } from 'react'

import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'
import { BrushOptions } from '@/features/painting/brush-options'
import { pixelLayerToolReason } from '@/features/painting/pixel-layer-tool'

/** The brush: paints colour on the selected pixel layer (decisions 26 and 28 of the painting to-do). */
export const BRUSH_TOOL: LayerToolDefinition = {
  id: 'brush',
  label: 'Brush',
  Icon: RiBrushLine,
  unusableReason: pixelLayerToolReason('Select a pixel layer to paint on.'),
  Options: BrushOptions,
  Overlay: lazy(() =>
    import('@/features/painting/paint-overlay').then((module) => ({
      default: module.BrushOverlay,
    })),
  ),
}
