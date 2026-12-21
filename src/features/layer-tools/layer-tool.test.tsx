import { RiBrushLine, RiCircleLine, RiSquareLine } from '@remixicon/react'
import { describe, expect, it } from 'vitest'

import {
  isLayerToolGroup,
  layerToolById,
  layerToolGroupById,
  layerToolsIn,
  nextToolOf,
  shownToolOf,
} from '@/features/layer-tools/layer-tool'
import type {
  LayerToolDefinition,
  LayerToolEntry,
  LayerToolGroupDefinition,
} from '@/features/layer-tools/layer-tool'

function NoOptions(): React.JSX.Element {
  return <p>No options</p>
}

function tool(id: string, Icon = RiBrushLine): LayerToolDefinition {
  return {
    id,
    label: id,
    Icon,
    unusableReason: () => undefined,
    Options: NoOptions,
  }
}

const BRUSH = tool('brush')
const SQUARE = tool('square', RiSquareLine)
const ROUND = tool('round', RiCircleLine)
const GROUP: LayerToolGroupDefinition = {
  id: 'figures',
  label: 'Figures',
  tools: [SQUARE, ROUND],
}
const ENTRIES: ReadonlyArray<LayerToolEntry> = [BRUSH, GROUP]

describe('layer tools and their groups', () => {
  it('tells a group from a tool', () => {
    expect(isLayerToolGroup(GROUP)).toBe(true)
    expect(isLayerToolGroup(BRUSH)).toBe(false)
  })

  it("lists every tool, with a group's tools in its place", () => {
    expect(layerToolsIn(ENTRIES)).toEqual([BRUSH, SQUARE, ROUND])
  })

  it('finds a tool by id, in a group or not', () => {
    expect(layerToolById(ENTRIES, 'brush')).toBe(BRUSH)
    expect(layerToolById(ENTRIES, 'round')).toBe(ROUND)
    expect(layerToolById(ENTRIES, 'figures')).toBeUndefined()
    expect(layerToolById(ENTRIES, undefined)).toBeUndefined()
  })

  it('finds a group by id', () => {
    expect(layerToolGroupById(ENTRIES, 'figures')).toBe(GROUP)
    expect(layerToolGroupById(ENTRIES, 'brush')).toBeUndefined()
  })

  it('moves to the tool after the one shown, back to the first after the last', () => {
    expect(nextToolOf(GROUP, undefined)).toBe(ROUND)
    expect(nextToolOf(GROUP, 'round')).toBe(SQUARE)
  })

  it('shows the tool picked from a group last, else its first', () => {
    expect(shownToolOf(GROUP, 'round')).toBe(ROUND)
    expect(shownToolOf(GROUP, undefined)).toBe(SQUARE)
    expect(shownToolOf(GROUP, 'brush')).toBe(SQUARE)
  })
})
