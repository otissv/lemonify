import type { RemixiconComponentType } from '@remixicon/react'
import type { ComponentType, LazyExoticComponent } from 'react'

import type { LayerToolGroupName } from '@/features/layer-tools/layer-tool-groups'
import type { PipelineStep } from '@/features/pipeline/pipeline'

/** What a tool's options are given in the Tool options tab. */
export interface LayerToolOptionsProps {
  documentId: string
}

/** What a tool draws on the canvas is given: the document and the selected step, which the tool fits. */
export interface LayerToolOverlayProps {
  documentId: string
  step: PipelineStep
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
  /** What the tool draws on the picture and how it takes the pointer, while it is picked and fits the selected step; loaded when first shown. */
  Overlay?: LazyExoticComponent<ComponentType<LayerToolOverlayProps>>
}

/**
 * Layer tools that share one toolbar button, as the shape tools do: the button
 * shows the tool picked from the group last, and opens a menu of the others.
 */
export interface LayerToolGroupDefinition extends LayerToolGroupName {
  tools: readonly [LayerToolDefinition, ...LayerToolDefinition[]]
}

/** What the toolbar lists: a tool, or a group of tools under one button. */
export type LayerToolEntry = LayerToolDefinition | LayerToolGroupDefinition

export function isLayerToolGroup(
  entry: LayerToolEntry,
): entry is LayerToolGroupDefinition {
  return 'tools' in entry
}

/** Every tool among `entries`, with each group's tools in its place. */
export function layerToolsIn(
  entries: ReadonlyArray<LayerToolEntry>,
): LayerToolDefinition[] {
  const tools: LayerToolDefinition[] = []
  for (const entry of entries) {
    if (isLayerToolGroup(entry)) tools.push(...entry.tools)
    else tools.push(entry)
  }
  return tools
}

/** The tool with this id among `entries`, in a group or not, or undefined when there is none. */
export function layerToolById(
  entries: ReadonlyArray<LayerToolEntry>,
  id: string | undefined,
): LayerToolDefinition | undefined {
  if (id === undefined) return undefined
  return layerToolsIn(entries).find((tool) => tool.id === id)
}

/** The group with this id among `entries`, or undefined when there is none. */
export function layerToolGroupById(
  entries: ReadonlyArray<LayerToolEntry>,
  id: string,
): LayerToolGroupDefinition | undefined {
  for (const entry of entries) {
    if (isLayerToolGroup(entry) && entry.id === id) return entry
  }
  return undefined
}

/** The tool after the one a group's button shows, back to the first after the last. */
export function nextToolOf(
  group: LayerToolGroupDefinition,
  chosen: string | undefined,
): LayerToolDefinition {
  const index = group.tools.indexOf(shownToolOf(group, chosen))
  return group.tools[(index + 1) % group.tools.length] ?? group.tools[0]
}

/** The tool a group's button shows: the one picked from it last, else its first. */
export function shownToolOf(
  group: LayerToolGroupDefinition,
  chosen: string | undefined,
): LayerToolDefinition {
  return group.tools.find((tool) => tool.id === chosen) ?? group.tools[0]
}
