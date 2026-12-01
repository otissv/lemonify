import { RiEraserLine } from '@remixicon/react'
import { lazy } from 'react'

import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'
import { EraserOptions } from '@/features/painting/eraser-options'
import { imageLayerToolReason } from '@/features/painting/image-layer-tool'

/** The eraser: erases the selected image layer's image and paint, with settings of its own (decisions 11 and 28 of the painting to-do). */
export const ERASER_TOOL: LayerToolDefinition = {
  id: 'eraser',
  label: 'Eraser',
  Icon: RiEraserLine,
  unusableReason: imageLayerToolReason('Select an image layer to erase.'),
  Options: EraserOptions,
  Overlay: lazy(() =>
    import('@/features/painting/paint-overlay').then((module) => ({
      default: module.EraserOverlay,
    })),
  ),
}
