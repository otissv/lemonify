import { AI_TOOLS, AiToolId, isAiStepTool } from '@/features/ai/ai-tools'
import type { AiStepToolId, AiToolSummary } from '@/features/ai/ai-tools'
import { EDITING_OP_NAMES } from '@/features/pipeline/pipeline'
import { LUT_STEP_KIND, LUT_STEP_LABEL } from '@/features/luts/lut-step'
import {
  PORTRAIT_FOCUS_KIND,
  PORTRAIT_FOCUS_LABEL,
} from '@/features/portrait-focus/portrait-focus'
import { SHARP_OP_GROUPS, opLabel } from '@/features/workflows/sharp-op-fields'

/** Which tool to add: a Sharp operation by name, an AI step's tool by id, or Portrait focus (AI tools decision 25), a step of its own kind. */
export type ToolChoice =
  | { kind: 'sharp'; value: string }
  | { kind: 'ai'; value: AiStepToolId }
  | { kind: 'portrait-focus'; value: typeof PORTRAIT_FOCUS_KIND }
  | { kind: 'lut'; value: typeof LUT_STEP_KIND }

/** A tool that can be added to a document's pipeline as a step, with the name it is listed by. */
export type ToolEntry = ToolChoice & { label: string }

export interface ToolGroup {
  label: string
  tools: ReadonlyArray<ToolEntry>
}

/** The AI tools that add a step; a mask tool such as Remove background is in a layer's mask options instead. Portrait focus is offered where the server has the Depth map model it works its depth out with. */
function aiGroup(tools: ReadonlyArray<AiToolSummary>): ToolGroup {
  const entries: ToolEntry[] = []
  for (const { id } of tools) {
    if (!isAiStepTool(id)) continue
    entries.push({ kind: 'ai', value: id, label: AI_TOOLS[id].label })
  }
  if (tools.some(({ id }) => id === AiToolId.DepthMap))
    entries.push({
      kind: 'portrait-focus',
      value: PORTRAIT_FOCUS_KIND,
      label: PORTRAIT_FOCUS_LABEL,
    })
  return { label: 'AI', tools: entries }
}

/** The group the LUT step is listed in, with Sharp's colour tools (LUT decision 5). */
export const LUT_TOOL_GROUP = 'Colour'

function editingGroups(): Array<ToolGroup> {
  const groups: Array<ToolGroup> = []
  for (const group of SHARP_OP_GROUPS) {
    const tools: Array<ToolEntry> = []
    for (const op of group.ops) {
      if (EDITING_OP_NAMES.includes(op)) {
        tools.push({ kind: 'sharp', value: op, label: opLabel(op) })
      }
    }
    if (group.label === LUT_TOOL_GROUP)
      tools.push({ kind: 'lut', value: LUT_STEP_KIND, label: LUT_STEP_LABEL })
    if (tools.length > 0) groups.push({ label: group.label, tools })
  }
  return groups
}

/** Every tool that adds a step, grouped: the server's AI tools, then Sharp's Geometry, Filters and Colour. The Output group is left to Export. */
export function toolGroups(
  aiTools: ReadonlyArray<AiToolSummary>,
): Array<ToolGroup> {
  const ai = aiGroup(aiTools)
  return [...(ai.tools.length > 0 ? [ai] : []), ...editingGroups()]
}

/** The tools whose name contains `query` (ignoring case and spaces); groups with none are left out. */
export function searchTools(
  groups: ReadonlyArray<ToolGroup>,
  query: string,
): Array<ToolGroup> {
  const wanted = query.replace(/\s+/g, '').toLowerCase()
  if (wanted === '') return [...groups]
  const found: Array<ToolGroup> = []
  for (const group of groups) {
    const tools: Array<ToolEntry> = []
    for (const tool of group.tools) {
      const name = `${tool.label}${tool.value}`
        .replace(/\s+/g, '')
        .toLowerCase()
      if (name.includes(wanted)) tools.push(tool)
    }
    if (tools.length > 0) found.push({ ...group, tools })
  }
  return found
}
