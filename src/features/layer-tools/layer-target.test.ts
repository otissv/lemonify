import { describe, expect, it } from 'vitest'

import { REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import { MASK_TOOL_IDS } from '@/features/masks/mask-tools'
import { LAYER_TOOLS } from '@/features/layer-tools/document-layer-tools'
import {
  layerTargetOf,
  layerToolsFor,
  targetToolIds,
} from '@/features/layer-tools/layer-target'
import {
  isLayerToolGroup,
  layerToolsIn,
} from '@/features/layer-tools/layer-tool'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createMaskLayerStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'

import {
  FOCUS_TOOL,
  FOCUS_TOOL_ID,
  NO_DEPTH_YET,
} from '@/features/portrait-focus/focus-tool'
import { createPortraitFocusStep } from '@/features/portrait-focus/portrait-focus'

const LAYER = createPixelLayerStep()
const MASKED = { ...createPixelLayerStep(), mask: asStepMask(REVEAL_ALL) }
const MASK_LAYER = createMaskLayerStep(REVEAL_ALL)
const BLUR = createSharpStep('blur', { sigma: 1 })

function ids(target: ReturnType<typeof layerTargetOf>): string[] {
  return layerToolsIn(layerToolsFor(LAYER_TOOLS, targetToolIds(target))).map(
    (tool) => tool.id,
  )
}

describe('what the layer toolbar works on (painting decisions 26 and 39)', () => {
  it("is the selected layer, or its mask once the mask is clicked, and a mask layer's mask always", () => {
    expect(layerTargetOf(LAYER, false, false)).toEqual({
      kind: 'layer',
      step: LAYER,
    })
    expect(layerTargetOf(LAYER, true, false)).toEqual({
      kind: 'layer',
      step: LAYER,
    })
    expect(layerTargetOf(MASKED, true, false)).toEqual({
      kind: 'mask',
      of: 'mask',
      step: MASKED,
    })
    expect(layerTargetOf(MASK_LAYER, false, false)).toEqual({
      kind: 'mask',
      of: 'mask',
      step: MASK_LAYER,
    })
    expect(layerTargetOf(undefined, true, false)).toBeUndefined()
  })

  it("is the pixel layer's selection, painted with the mask tools, in Quick Mask (masks decision 13), and Quick Mask does nothing on another step", () => {
    expect(layerTargetOf(LAYER, false, true)).toEqual({
      kind: 'mask',
      of: 'selection',
      step: LAYER,
    })
    expect(layerTargetOf(MASKED, true, true)).toEqual({
      kind: 'mask',
      of: 'selection',
      step: MASKED,
    })
    expect(layerTargetOf(BLUR, false, true)).toEqual({
      kind: 'layer',
      step: BLUR,
    })
    expect(ids(layerTargetOf(LAYER, false, true))).toEqual(
      layerToolsIn(layerToolsFor(LAYER_TOOLS, MASK_TOOL_IDS)).map(
        (tool) => tool.id,
      ),
    )
  })

  it("lists a pixel layer's tools from its layer-kinds entry: every tool there is today but Portrait focus's", () => {
    expect(ids(layerTargetOf(LAYER, false, false))).toEqual(
      layerToolsIn(LAYER_TOOLS)
        .map((tool) => tool.id)
        .filter((id) => id !== FOCUS_TOOL_ID),
    )
  })

  it('lists only the Focus tool for a Portrait focus step (AI tools decision 27), usable once its depth is worked out', () => {
    const focus = createPortraitFocusStep()
    const target = layerTargetOf(focus, false, false)
    expect(ids(target)).toEqual([FOCUS_TOOL_ID])
    if (target === undefined) throw new Error('No target.')
    expect(FOCUS_TOOL.unusableReason?.(target)).toBe(NO_DEPTH_YET)
    const withDepth = {
      ...focus,
      depth: { digest: 'd'.repeat(64), from: 'a'.repeat(64) },
    }
    expect(
      FOCUS_TOOL.unusableReason?.({ kind: 'layer', step: withDepth }),
    ).toBeUndefined()
  })

  it("lists a mask's own tools, sharing the brush, eraser, shape and gradient tools' definitions", () => {
    const tools = layerToolsFor(
      LAYER_TOOLS,
      targetToolIds(layerTargetOf(MASK_LAYER, false, false)),
    )

    expect(layerToolsIn(tools).map((tool) => tool.id)).toEqual([
      'brush',
      'eraser',
      'rectangle',
      'ellipse',
      'polyline',
      'gradient',
    ])
    expect(new Set(layerToolsIn(tools).map((tool) => tool.id))).toEqual(
      new Set(MASK_TOOL_IDS),
    )
    const shapes = tools.find((entry) => entry.id === 'shapes')
    expect(shapes !== undefined && isLayerToolGroup(shapes)).toBe(true)
    for (const tool of layerToolsIn(tools))
      expect(layerToolsIn(LAYER_TOOLS)).toContain(tool)
  })

  it('lists nothing for a step that no layer tool works on, or when nothing is selected', () => {
    expect(ids(layerTargetOf(BLUR, false, false))).toEqual([])
    expect(ids(undefined)).toEqual([])
  })
})
