/** A layer tool or a group of them, named apart from the tool itself so the keybindings can list its actions without loading it. */
export interface LayerToolGroupName {
  /** Kept in the screen state and in its action ids, so it never changes once shipped. */
  id: string
  label: string
}

export const SHAPE_TOOL_GROUP: LayerToolGroupName = {
  id: 'shapes',
  label: 'Shape tools',
}

export const FILL_TOOL_GROUP: LayerToolGroupName = {
  id: 'fills',
  label: 'Gradient and paint bucket',
}

export const MARQUEE_TOOL_GROUP: LayerToolGroupName = {
  id: 'marquee',
  label: 'Marquee tools',
}

export const LASSO_TOOL_GROUP: LayerToolGroupName = {
  id: 'lassos',
  label: 'Lasso tools',
}

/** Every layer tool group, in toolbar order. */
export const LAYER_TOOL_GROUPS: ReadonlyArray<LayerToolGroupName> = [
  MARQUEE_TOOL_GROUP,
  LASSO_TOOL_GROUP,
  SHAPE_TOOL_GROUP,
  FILL_TOOL_GROUP,
]

/** Every layer tool that is not in a group, in toolbar order, each with a key action (agent painting decision 11). */
export const SINGLE_LAYER_TOOLS: ReadonlyArray<LayerToolGroupName> = [
  { id: 'wand', label: 'Magic wand' },
  { id: 'brush', label: 'Brush' },
  { id: 'eraser', label: 'Eraser' },
  { id: 'smudge', label: 'Smudge' },
  { id: 'clone', label: 'Clone' },
  { id: 'heal', label: 'Heal' },
  { id: 'objectRemoval', label: 'Object removal' },
  { id: 'generativeFill', label: 'Generative fill' },
  { id: 'portraitFocus', label: 'Focus' },
]

const PREFIX = 'layer.'
const NEXT_SUFFIX = '.next'

/** The id of the action that picks a layer tool that is not in a group. */
export function pickToolActionId(toolId: string): string {
  return `${PREFIX}${toolId}`
}

/** The id of the action that picks the tool a group's button shows. */
export function pickGroupActionId(groupId: string): string {
  return `${PREFIX}${groupId}`
}

/** The id of the action that moves a group's button to its next tool and picks it (agent painting decision 10). */
export function nextInGroupActionId(groupId: string): string {
  return `${PREFIX}${groupId}${NEXT_SUFFIX}`
}

/** What a layer tool action does; undefined for any other action. */
export type LayerToolAction =
  | { kind: 'tool'; toolId: string }
  | { kind: 'group'; groupId: string }
  | { kind: 'next'; groupId: string }

export function layerToolActionOf(
  actionId: string,
): LayerToolAction | undefined {
  for (const tool of SINGLE_LAYER_TOOLS) {
    if (actionId === pickToolActionId(tool.id)) {
      return { kind: 'tool', toolId: tool.id }
    }
  }
  for (const group of LAYER_TOOL_GROUPS) {
    if (actionId === pickGroupActionId(group.id)) {
      return { kind: 'group', groupId: group.id }
    }
    if (actionId === nextInGroupActionId(group.id)) {
      return { kind: 'next', groupId: group.id }
    }
  }
  return undefined
}
