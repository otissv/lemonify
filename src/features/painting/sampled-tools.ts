import { RiFileCopyLine, RiFirstAidKitLine } from '@remixicon/react'
import { lazy } from 'react'

import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'
import { imageLayerToolReason } from '@/features/painting/image-layer-tool'
import { CloneOptions, HealOptions } from '@/features/painting/sampled-options'

/** The clone: copies the selected image layer's own pixels from a source (section 4 of the painting to-do). */
export const CLONE_TOOL: LayerToolDefinition = {
  id: 'clone',
  label: 'Clone',
  Icon: RiFileCopyLine,
  unusableReason: imageLayerToolReason('Select an image layer to clone on.'),
  Options: CloneOptions,
  Overlay: lazy(() =>
    import('@/features/painting/sampled-overlay').then((module) => ({
      default: module.CloneOverlay,
    })),
  ),
}

/** The heal: copies from a source like the clone and blends the copy in with no seam (decision 32). */
export const HEAL_TOOL: LayerToolDefinition = {
  id: 'heal',
  label: 'Heal',
  Icon: RiFirstAidKitLine,
  unusableReason: imageLayerToolReason('Select an image layer to heal.'),
  Options: HealOptions,
  Overlay: lazy(() =>
    import('@/features/painting/sampled-overlay').then((module) => ({
      default: module.HealOverlay,
    })),
  ),
}
