import type { LayerToolEntry } from '@/features/layer-tools/layer-tool'
import { BRUSH_TOOL } from '@/features/painting/brush-tool'
import { ERASER_TOOL } from '@/features/painting/eraser-tool'
import { FILL_TOOLS } from '@/features/painting/fill-tools'
import { CLONE_TOOL, HEAL_TOOL } from '@/features/painting/sampled-tools'
import { SHAPE_TOOLS } from '@/features/painting/shape-tool'
import { SMUDGE_TOOL } from '@/features/painting/smudge-tool'

/** The layer tools of a document, in toolbar order. Adding a tool is an entry here, or in a group here. */
export const LAYER_TOOLS: ReadonlyArray<LayerToolEntry> = [
  BRUSH_TOOL,
  ERASER_TOOL,
  SMUDGE_TOOL,
  CLONE_TOOL,
  HEAL_TOOL,
  SHAPE_TOOLS,
  FILL_TOOLS,
]
