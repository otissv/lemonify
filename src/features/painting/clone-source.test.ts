import { describe, expect, it } from 'vitest'

import {
  chosenSource,
  crosshairAt,
  strokeOffset,
} from '@/features/painting/clone-source'

describe('the source a clone or heal copies from (decisions 29 and 30)', () => {
  const source = chosenSource('layer-1', { x: 40, y: 10 })

  it('is a point on one layer, with no offset until a stroke starts', () => {
    expect(source).toEqual({
      stepId: 'layer-1',
      point: { x: 40, y: 10 },
      offset: undefined,
    })
  })

  it('aligned, takes its offset from the first stroke and keeps it for every stroke after', () => {
    const first = strokeOffset(source, { x: 100, y: 50 }, true)
    expect(first.offset).toEqual({ x: -60, y: -40 })
    const second = strokeOffset(first.source, { x: 130, y: 70 }, true)
    expect(second.offset).toEqual({ x: -60, y: -40 })
    expect(second.source).toBe(first.source)
  })

  it('not aligned, starts every stroke at the source point', () => {
    const first = strokeOffset(source, { x: 100, y: 50 }, false)
    expect(first.offset).toEqual({ x: -60, y: -40 })
    const second = strokeOffset(first.source, { x: 130, y: 70 }, false)
    expect(second.offset).toEqual({ x: -90, y: -60 })
    expect(second.source).toEqual(source)
  })

  it('shows its crosshair where the next copy comes from', () => {
    expect(crosshairAt(source, { x: 5, y: 5 }, true)).toEqual({ x: 40, y: 10 })
    const aligned = strokeOffset(source, { x: 100, y: 50 }, true).source
    expect(crosshairAt(aligned, { x: 110, y: 55 }, true)).toEqual({
      x: 50,
      y: 15,
    })
    expect(crosshairAt(aligned, { x: 110, y: 55 }, false)).toEqual({
      x: 40,
      y: 10,
    })
  })
})
