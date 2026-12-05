import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'
import { BRUSH_TOOL } from '@/features/painting/brush-tool'
import { ERASER_TOOL } from '@/features/painting/eraser-tool'
import { CLONE_TOOL, HEAL_TOOL } from '@/features/painting/sampled-tools'
import { SMUDGE_TOOL } from '@/features/painting/smudge-tool'

/** The layer tools of a document, in toolbar order. Adding a tool is an entry here. */
export const LAYER_TOOLS: ReadonlyArray<LayerToolDefinition> = [
  BRUSH_TOOL,
  ERASER_TOOL,
  SMUDGE_TOOL,
  CLONE_TOOL,
  HEAL_TOOL,
]
