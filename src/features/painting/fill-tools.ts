import { RiContrastDropLine, RiPaintFill } from '@remixicon/react'
import { lazy } from 'react'

import { FILL_TOOL_GROUP } from '@/features/layer-tools/layer-tool-groups'
import type {
  LayerToolDefinition,
  LayerToolGroupDefinition,
} from '@/features/layer-tools/layer-tool'
import { BucketOptions } from '@/features/painting/bucket-options'
import { GradientOptions } from '@/features/painting/gradient-options'
import { pixelLayerToolReason } from '@/features/painting/pixel-layer-tool'

/** Blends between colours over the selected pixel layer (decision 34 of the painting to-do). */
export const GRADIENT_TOOL: LayerToolDefinition = {
  id: 'gradient',
  label: 'Gradient',
  Icon: RiContrastDropLine,
  unusableReason: pixelLayerToolReason('Select a pixel layer to draw on.'),
  Options: GradientOptions,
  Overlay: lazy(() =>
    import('@/features/painting/gradient-overlay').then(
      ({ GradientOverlay }) => ({
        default: GradientOverlay,
      }),
    ),
  ),
}

/** Fills the area of similar colour around a point of the selected pixel layer (decisions 35 and 40). */
export const BUCKET_TOOL: LayerToolDefinition = {
  id: 'bucket',
  label: 'Paint bucket',
  Icon: RiPaintFill,
  unusableReason: pixelLayerToolReason('Select a pixel layer to fill.'),
  Options: BucketOptions,
  Overlay: lazy(() =>
    import('@/features/painting/bucket-overlay').then(({ BucketOverlay }) => ({
      default: BucketOverlay,
    })),
  ),
}

/** The gradient and the paint bucket under one toolbar button, as in Photoshop (decision 38 of the painting to-do). */
export const FILL_TOOLS: LayerToolGroupDefinition = {
  ...FILL_TOOL_GROUP,
  tools: [GRADIENT_TOOL, BUCKET_TOOL],
}
