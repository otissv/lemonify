import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'
import { BRUSH_TOOL } from '@/features/painting/brush-tool'
import { ERASER_TOOL } from '@/features/painting/eraser-tool'

/** The layer tools of a document, in toolbar order. Adding a tool is an entry here. */
export const LAYER_TOOLS: ReadonlyArray<LayerToolDefinition> = [
  BRUSH_TOOL,
  ERASER_TOOL,
]
