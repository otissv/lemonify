import { describe, expect, it } from 'vitest'

import { createSharpStep } from '@/features/pipeline/pipeline'
import type { SharpStep } from '@/features/pipeline/pipeline'
import {
  SHARP_OP_PREVIEW,
  sharpStepAtScale,
} from '@/features/pipeline/plan/sharp-op-preview'
import { SHARP_OP_NAMES } from '@/lib/images/sharp/ops'

const QUARTER = 0.25
const HALF = 0.5

function scaled(
  op: string,
  options: SharpStep['options'],
  scale: number,
): SharpStep['options'] | undefined {
  return sharpStepAtScale(createSharpStep(op, options), scale)?.options
}

describe('Sharp steps at the preview scale (decision 14 of the browser preview to-do)', () => {
  it('has an entry for every Sharp operation', () => {
    expect(Object.keys(SHARP_OP_PREVIEW).sort()).toEqual(
      [...SHARP_OP_NAMES].sort(),
    )
  })

  it('multiplies sizes and distances in pixels, rounding whole pixels and keeping at least one', () => {
    expect(scaled('resize', { width: 2000, height: 1000 }, QUARTER)).toEqual({
      width: 500,
      height: 250,
    })
    expect(scaled('resize', { width: 2 }, QUARTER)).toEqual({ width: 1 })
    expect(
      scaled('extend', { top: 10, left: 3, background: '#fff' }, HALF),
    ).toEqual({ top: 5, left: 2, background: '#fff' })
    expect(
      scaled('extract', { left: 101, top: 50, width: 400, height: 3 }, HALF),
    ).toEqual({ left: 51, top: 25, width: 200, height: 2 })
    expect(scaled('trim', { margin: 8, threshold: 10 }, QUARTER)).toEqual({
      margin: 2,
      threshold: 10,
    })
    expect(scaled('dilate', { width: 1 }, QUARTER)).toEqual({ width: 1 })
    expect(scaled('erode', { width: 8 }, QUARTER)).toEqual({ width: 2 })
    expect(scaled('median', { size: 9 }, HALF)).toEqual({ size: 5 })
    expect(scaled('clahe', { width: 64, height: 32 }, QUARTER)).toEqual({
      width: 16,
      height: 8,
    })
    expect(
      scaled('affine', { matrix: [1, 0, 0, 1], odx: 10, idy: 3 }, QUARTER),
    ).toEqual({ matrix: [1, 0, 0, 1], odx: 2.5, idy: 0.75 })
  })

  it('multiplies the radius of a blur or a sharpen, within what Sharp takes', () => {
    expect(scaled('blur', { sigma: 4 }, QUARTER)).toEqual({ sigma: 1 })
    expect(scaled('blur', { sigma: 0.5 }, QUARTER)).toEqual({ sigma: 0.3 })
    expect(scaled('blur', {}, QUARTER)).toEqual({})
    expect(scaled('sharpen', { sigma: 2, m1: 1.5 }, HALF)).toEqual({
      sigma: 1,
      m1: 1.5,
    })
  })

  it('leaves alone what is not measured in pixels', () => {
    expect(scaled('tint', { colour: '#ff0000' }, QUARTER)).toEqual({
      colour: '#ff0000',
    })
    expect(scaled('scale', { percent: 200 }, QUARTER)).toEqual({ percent: 200 })
    expect(scaled('rotate', { angle: 30 }, QUARTER)).toEqual({ angle: 30 })
    expect(scaled('modulate', { brightness: 2 }, QUARTER)).toEqual({
      brightness: 2,
    })
  })

  it('cannot scale a fixed kernel or a second image faithfully, so those stay on the server', () => {
    expect(
      scaled(
        'convolve',
        { width: 3, height: 3, kernel: [0, 0, 0, 0, 1, 0, 0, 0, 0] },
        HALF,
      ),
    ).toBeUndefined()
    expect(
      scaled('boolean', { operand: '/a.png', operator: 'and' }, HALF),
    ).toBeUndefined()
    expect(scaled('joinChannel', { images: '/a.png' }, HALF)).toBeUndefined()
    expect(
      scaled('composite', { images: [{ input: '/a.png' }] }, HALF),
    ).toBeUndefined()
  })

  it('keeps the step’s id, blend and everything else', () => {
    const step = {
      ...createSharpStep('blur', { sigma: 4 }),
      blend: { mode: 'multiply' as const, opacity: 50 },
    }
    expect(sharpStepAtScale(step, QUARTER)).toEqual({
      ...step,
      options: { sigma: 1 },
    })
  })

  it('leaves every step as it is at full size', () => {
    const step = createSharpStep('extract', {
      left: 1,
      top: 1,
      width: 3,
      height: 3,
    })
    expect(sharpStepAtScale(step, 1)).toEqual(step)
  })
})
