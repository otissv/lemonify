import type { RemixiconComponentType } from '@remixicon/react'
import type { ComponentType } from 'react'

import type { PipelineStep } from '@/features/pipeline/pipeline'

/** What a tool's options are given in the Tool options tab. */
export interface LayerToolOptionsProps {
  documentId: string
}

/**
 * A tool in the layer tools toolbar beside the canvas, used on the selected
 * layer, such as the brush. The toolbar and the Tool options tab know nothing
 * about any one tool: each says here what it is called, its icon, which layers
 * it fits and what its options are.
 */
export interface LayerToolDefinition {
  /** Kept in the screen state while the tool is picked. */
  id: string
  label: string
  Icon: RemixiconComponentType
  /** Why the tool cannot be used on the selected step (undefined when nothing is selected), shown as its hint; undefined when it can. */
  unusableReason: (step: PipelineStep | undefined) => string | undefined
  /** The tool's settings, shown in the Tool options tab while it is picked. */
  Options: ComponentType<LayerToolOptionsProps>
}

/** The layer tools of a document, in toolbar order. Adding a tool is an entry here. */
export const LAYER_TOOLS: ReadonlyArray<LayerToolDefinition> = []

/** The tool with this id among `tools`, or undefined when there is none. */
export function layerToolById(
  tools: ReadonlyArray<LayerToolDefinition>,
  id: string | undefined,
): LayerToolDefinition | undefined {
  if (id === undefined) return undefined
  return tools.find((tool) => tool.id === id)
}
