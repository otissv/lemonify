import { RiFingerprintLine } from '@remixicon/react'
import { lazy } from 'react'

import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'
import { imageLayerToolReason } from '@/features/painting/image-layer-tool'
import { SmudgeOptions } from '@/features/painting/smudge-options'

/** The smudge: drags the colour of the selected image layer along a stroke, with settings of its own (section 3 of the painting to-do). */
export const SMUDGE_TOOL: LayerToolDefinition = {
  id: 'smudge',
  label: 'Smudge',
  Icon: RiFingerprintLine,
  unusableReason: imageLayerToolReason('Select an image layer to smudge.'),
  Options: SmudgeOptions,
  Overlay: lazy(() =>
    import('@/features/painting/paint-overlay').then((module) => ({
      default: module.SmudgeOverlay,
    })),
  ),
}
