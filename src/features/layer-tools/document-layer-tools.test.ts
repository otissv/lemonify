import {
  LASSO_TOOLS,
  MARQUEE_TOOLS,
  WAND_TOOL,
} from '@/features/painting/selection-tools'
import { describe, expect, it } from 'vitest'

import { GENERATIVE_FILL_TOOL } from '@/features/ai/generative-fill-tool'
import { OBJECT_REMOVAL_TOOL } from '@/features/ai/object-removal-tool'
import { isLayerToolGroup } from '@/features/layer-tools/layer-tool'
import {
  LAYER_TOOL_GROUPS,
  SINGLE_LAYER_TOOLS,
} from '@/features/layer-tools/layer-tool-groups'
import { BRUSH_TOOL } from '@/features/painting/brush-tool'
import { ERASER_TOOL } from '@/features/painting/eraser-tool'
import {
  BUCKET_TOOL,
  FILL_TOOLS,
  GRADIENT_TOOL,
} from '@/features/painting/fill-tools'
import { CLONE_TOOL, HEAL_TOOL } from '@/features/painting/sampled-tools'
import {
  CURVE_TOOL,
  ELLIPSE_TOOL,
  LINE_TOOL,
  POLYLINE_TOOL,
  RECTANGLE_TOOL,
  SHAPE_TOOLS,
} from '@/features/painting/shape-tool'
import { SMUDGE_TOOL } from '@/features/painting/smudge-tool'

import { FOCUS_TOOL } from '@/features/portrait-focus/focus-tool'

import { LAYER_TOOLS } from './document-layer-tools'

describe("a document's layer tools", () => {
  it('are the marquees, the lassos and the magic wand, then the brush, the eraser, the smudge, the clone, the heal, the shape tools, then the gradient and paint bucket, then Object removal, Generative fill, then the Focus of Portrait focus', () => {
    expect(LAYER_TOOLS).toEqual([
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
    ])
  })

  it('group the marquees and the lassos under a button each, as in Photoshop (painting decision 38)', () => {
    expect(MARQUEE_TOOLS.tools.map((tool) => [tool.id, tool.label])).toEqual([
      ['select-rectangle', 'Rectangular marquee'],
      ['select-ellipse', 'Elliptical marquee'],
    ])
    expect(LASSO_TOOLS.tools.map((tool) => [tool.id, tool.label])).toEqual([
      ['lasso', 'Lasso'],
      ['polygon-lasso', 'Polygonal lasso'],
    ])
    expect(WAND_TOOL.unusableReason).toBeUndefined()
  })

  it('group the gradient and the paint bucket under one button, as in Photoshop (painting decision 38)', () => {
    expect(FILL_TOOLS).toMatchObject({
      id: 'fills',
      label: 'Gradient and paint bucket',
    })
    expect(FILL_TOOLS.tools).toEqual([GRADIENT_TOOL, BUCKET_TOOL])
    expect(FILL_TOOLS.tools.map((tool) => [tool.id, tool.label])).toEqual([
      ['gradient', 'Gradient'],
      ['bucket', 'Paint bucket'],
    ])
  })

  it('group a tool for each shape (agent painting decision 8)', () => {
    expect(SHAPE_TOOLS).toMatchObject({ id: 'shapes', label: 'Shape tools' })
    expect(SHAPE_TOOLS.tools).toEqual([
      RECTANGLE_TOOL,
      ELLIPSE_TOOL,
      LINE_TOOL,
      POLYLINE_TOOL,
      CURVE_TOOL,
    ])
    expect(SHAPE_TOOLS.tools.map((tool) => [tool.id, tool.label])).toEqual([
      ['rectangle', 'Rectangle'],
      ['ellipse', 'Ellipse'],
      ['line', 'Line'],
      ['polyline', 'Polyline'],
      ['curve', 'Curve'],
    ])
  })

  it('name every group the keybindings list, and no other', () => {
    const groups = []
    for (const entry of LAYER_TOOLS) {
      if (isLayerToolGroup(entry))
        groups.push({ id: entry.id, label: entry.label })
    }
    expect(groups).toEqual(LAYER_TOOL_GROUPS)
  })

  it('name every tool outside a group the keybindings list, and no other', () => {
    const singles = []
    for (const entry of LAYER_TOOLS) {
      if (!isLayerToolGroup(entry))
        singles.push({ id: entry.id, label: entry.label })
    }
    expect(singles).toEqual(SINGLE_LAYER_TOOLS)
  })

  it('give every tool an id of its own', () => {
    const ids = new Set<string>()
    for (const entry of LAYER_TOOLS) {
      for (const tool of isLayerToolGroup(entry) ? entry.tools : [entry]) {
        expect(ids.has(tool.id), tool.id).toBe(false)
        ids.add(tool.id)
      }
    }
  })
})
