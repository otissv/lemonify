import { RiBrushAiLine } from '@remixicon/react'
import { lazy } from 'react'

import { ObjectRemovalOptions } from '@/features/ai/object-removal-options'
import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'

/** Object removal (AI tools decisions 16 to 20): paints what to remove on the selected pixel layer, and fills it with AI as a new layer above. */
export const OBJECT_REMOVAL_TOOL: LayerToolDefinition = {
  id: 'objectRemoval',
  label: 'Object removal',
  Icon: RiBrushAiLine,
  Options: ObjectRemovalOptions,
  Overlay: lazy(() =>
    import('@/features/ai/object-removal-overlay').then((module) => ({
      default: module.ObjectRemovalOverlay,
    })),
  ),
}
