import { RiFingerprintLine } from '@remixicon/react'
import { lazy } from 'react'

import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'
import { pixelLayerToolReason } from '@/features/painting/pixel-layer-tool'
import { SmudgeOptions } from '@/features/painting/smudge-options'

/** The smudge: drags the colour of the selected pixel layer along a stroke, with settings of its own (section 3 of the painting to-do). */
export const SMUDGE_TOOL: LayerToolDefinition = {
  id: 'smudge',
  label: 'Smudge',
  Icon: RiFingerprintLine,
  unusableReason: pixelLayerToolReason('Select a pixel layer to smudge.'),
  Options: SmudgeOptions,
  Overlay: lazy(() =>
    import('@/features/painting/paint-overlay').then((module) => ({
      default: module.SmudgeOverlay,
    })),
  ),
}
