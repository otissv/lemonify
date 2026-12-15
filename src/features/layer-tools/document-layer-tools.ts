import { GENERATIVE_FILL_TOOL } from '@/features/ai/generative-fill-tool'
import { OBJECT_REMOVAL_TOOL } from '@/features/ai/object-removal-tool'
import type { LayerToolEntry } from '@/features/layer-tools/layer-tool'
import { FOCUS_TOOL } from '@/features/portrait-focus/focus-tool'
import { BRUSH_TOOL } from '@/features/painting/brush-tool'
import { ERASER_TOOL } from '@/features/painting/eraser-tool'
import { FILL_TOOLS } from '@/features/painting/fill-tools'
import { CLONE_TOOL, HEAL_TOOL } from '@/features/painting/sampled-tools'
import { SHAPE_TOOLS } from '@/features/painting/shape-tool'
import {
  LASSO_TOOLS,
  MARQUEE_TOOLS,
  WAND_TOOL,
} from '@/features/painting/selection-tools'
import { SMUDGE_TOOL } from '@/features/painting/smudge-tool'

/** The layer tools of a document, in toolbar order. Adding a tool is an entry here, or in a group here. */
export const LAYER_TOOLS: ReadonlyArray<LayerToolEntry> = [
  MARQUEE_TOOLS,
  LASSO_TOOLS,
  WAND_TOOL,
  BRUSH_TOOL,
  ERASER_TOOL,
  SMUDGE_TOOL,
  CLONE_TOOL,
  HEAL_TOOL,
  SHAPE_TOOLS,
  FILL_TOOLS,
  OBJECT_REMOVAL_TOOL,
  GENERATIVE_FILL_TOOL,
  FOCUS_TOOL,
]
