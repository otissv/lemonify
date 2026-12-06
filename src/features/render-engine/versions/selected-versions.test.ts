import { describe, expect, it } from 'vitest'

import type { Selection } from '@/features/painting/selection'
import type { Stroke } from '@/features/painting/stroke'
import { StrokeReach } from '@/features/render-engine/browser-version'
import { StrokeDrawKind } from '@/features/render-engine/stroke-draws'
import {
  selectedVersion,
  strokeVersion,
} from '@/features/render-engine/versions/selected-versions'
import {
  AREA_VERSION,
  PAINT_VERSION,
  SMUDGE_VERSION,
} from '@/features/render-engine/versions/stroke-versions'

const SELECTION: Selection = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [10, 0], to: [40, 40] },
    },
  ],
}

const PAINT: Stroke = {
  id: '11111111-1111-4111-8111-111111111111',
  tool: 'paint',
  colour: '#ff0000',
  brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
  points: [
    [0, 10, 1],
    [30, 10, 1],
  ],
  clip: [
    [0, 0],
    [40, 0],
    [40, 40],
    [0, 40],
  ],
}

const PLACE = {
  scale: { x: 1, y: 1 },
  area: { left: 0, top: 0, right: 40, bottom: 20 },
  surface: { left: 0, top: 0, right: 40, bottom: 40 },
}

describe('a stroke drawn under a selection in the engines (painting decision 41)', () => {
  it('draws the stroke as it is, with how much the selection covers each pixel of the part drawn', () => {
    const draw = selectedVersion(PAINT_VERSION).draw(
      { ...PAINT, selection: SELECTION },
      PLACE,
    )

    expect(draw?.kind).toBe(StrokeDrawKind.Selected)
    if (draw?.kind !== StrokeDrawKind.Selected) return
    expect(draw.inner.kind).toBe(StrokeDrawKind.Lay)
    expect(draw.mask).toHaveLength(40 * 20)
    expect(draw.mask[10 * 40 + 5]).toBe(0)
    expect(draw.mask[10 * 40 + 20]).toBe(255)
  })

  it('draws a stroke with no selection as its own version does', () => {
    expect(selectedVersion(PAINT_VERSION).draw(PAINT, PLACE)).toEqual(
      PAINT_VERSION.draw(PAINT, PLACE),
    )
  })

  it('draws a stroke that reaches only its own pixels over the whole part at once, and keeps any other reach', () => {
    expect(selectedVersion(PAINT_VERSION).reach).toBe(StrokeReach.Whole)
    expect(selectedVersion(SMUDGE_VERSION).reach).toBe(StrokeReach.Along)
    expect(selectedVersion(AREA_VERSION).reach).toBe(StrokeReach.Whole)
  })

  it('picks the selected version only for a stroke made under a selection, the same one each time', () => {
    const strokes = { paint: PAINT_VERSION }
    expect(strokeVersion(strokes, PAINT)).toBe(PAINT_VERSION)
    const selected = strokeVersion(strokes, { ...PAINT, selection: SELECTION })
    expect(selected).not.toBe(PAINT_VERSION)
    expect(strokeVersion(strokes, { ...PAINT, selection: SELECTION })).toBe(
      selected,
    )
    expect(strokeVersion({}, PAINT)).toBeUndefined()
  })
})
