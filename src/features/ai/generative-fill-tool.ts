import { RiMagicLine } from '@remixicon/react'
import { lazy } from 'react'

import { GenerativeFillOptions } from '@/features/ai/generative-fill-options'
import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'

/** Generative fill (AI tools decisions 99 to 105): paints where to fill on the selected pixel layer, and paints what a prompt describes there with AI, as a new layer above. */
export const GENERATIVE_FILL_TOOL: LayerToolDefinition = {
  id: 'generativeFill',
  label: 'Generative fill',
  Icon: RiMagicLine,
  Options: GenerativeFillOptions,
  Overlay: lazy(() =>
    import('@/features/ai/generative-fill-overlay').then((module) => ({
      default: module.GenerativeFillOverlay,
    })),
  ),
}
