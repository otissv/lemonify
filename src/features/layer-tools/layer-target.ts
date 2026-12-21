import type { LayerToolEntry } from '@/features/layer-tools/layer-tool'
import { isLayerToolGroup } from '@/features/layer-tools/layer-tool'
import { MASK_TOOL_IDS } from '@/features/masks/mask-tools'
import { FOCUS_TOOL_ID } from '@/features/portrait-focus/focus-tool'
import {
  isLayerStep,
  isPixelLayer,
  layerKind,
} from '@/features/pipeline/layer-kinds'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'

/**
 * What the layer tools work on (painting decisions 26 and 39): the selected
 * step itself, or its mask once the mask is clicked in the sidebar. A mask
 * layer is its mask, so selecting one works on its mask.
 */
export type LayerTarget =
  | { kind: 'layer'; step: PipelineStep }
  /** A mask the mask tools work on: the step's own or a mask layer's, or a pixel layer's selection made into one in Quick Mask (masks decision 13). */
  | { kind: 'mask'; of: 'mask' | 'selection'; step: PipelineStep }

/** A mask the mask tools work on. */
export type MaskTarget = Extract<LayerTarget, { kind: 'mask' }>

/** What the tools work on with `step` selected, its mask clicked (`maskPicked`) or not, and Quick Mask on or off; undefined when nothing is selected. Quick Mask works on a pixel layer only. */
export function layerTargetOf(
  step: PipelineStep | undefined,
  maskPicked: boolean,
  quickMask: boolean,
): LayerTarget | undefined {
  if (step === undefined) return undefined
  if (quickMask && isPixelLayer(step))
    return { kind: 'mask', of: 'selection', step }
  if (step.kind === PipelineStepKind.MaskLayer)
    return { kind: 'mask', of: 'mask', step }
  if (maskPicked && step.mask !== undefined)
    return { kind: 'mask', of: 'mask', step }
  return { kind: 'layer', step }
}

/** The ids of the tools that work on the target: a mask's, or those its layer kind lists; none for a step no tool works on. */
export function targetToolIds(
  target: LayerTarget | undefined,
): ReadonlyArray<string> {
  if (target === undefined) return []
  if (target.kind === 'mask') return MASK_TOOL_IDS
  if (target.step.kind === PipelineStepKind.PortraitFocus)
    return [FOCUS_TOOL_ID]
  return isLayerStep(target.step) ? layerKind(target.step).tools : []
}

/** The toolbar's entries holding only the tools `ids` names, in the toolbar's order; a group keeps the tools it names and goes when it names none. */
export function layerToolsFor(
  entries: ReadonlyArray<LayerToolEntry>,
  ids: ReadonlyArray<string>,
): LayerToolEntry[] {
  const wanted = new Set(ids)
  const kept: LayerToolEntry[] = []
  for (const entry of entries) {
    if (!isLayerToolGroup(entry)) {
      if (wanted.has(entry.id)) kept.push(entry)
      continue
    }
    const [first, ...rest] = entry.tools.filter((tool) => wanted.has(tool.id))
    if (first !== undefined) kept.push({ ...entry, tools: [first, ...rest] })
  }
  return kept
}

/** What the mask tools work on, as the screen names it: "the mask", or "the selection" in Quick Mask. */
export function maskTargetName(target: MaskTarget): string {
  return target.of === 'selection' ? 'the selection' : 'the mask'
}
