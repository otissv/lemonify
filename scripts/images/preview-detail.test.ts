import { describe, expect, it } from 'vitest'

import { ValidationError } from '../../src/server/errors.ts'
import { detailLayout, gridLines, parseCrop } from './preview-detail.ts'

const CANVAS = { width: 64, height: 48 }

describe('a crop of the preview (agent painting decision 6)', () => {
  it('is x,y,width,height in the picture’s own pixels', () => {
    expect(parseCrop('16, 8,24,16')).toEqual({
      x: 16,
      y: 8,
      width: 24,
      height: 16,
    })
  })

  it('refuses anything but four whole numbers with a size', () => {
    for (const text of [
      '1,2,3',
      '1,2,3,4,5',
      'a,1,2,3',
      '1.5,0,2,2',
      '0,0,0,4',
      '-1,0,2,2',
    ]) {
      expect(() => parseCrop(text), text).toThrow(
        new ValidationError(
          'Give the crop as four whole numbers: x,y,width,height in the picture’s own pixels, with a width and height of at least 1.',
        ),
      )
    }
  })
})

describe('the layout of a detailed preview', () => {
  it('is the whole picture at its own size when nothing is asked', () => {
    expect(detailLayout(CANVAS, {})).toEqual({
      crop: { x: 0, y: 0, width: 64, height: 48 },
      region: { x: 0, y: 0, width: 1, height: 1 },
      size: { width: 64, height: 48 },
      grid: [],
    })
  })

  it('is the crop as a share of the picture, made bigger or smaller by the scale', () => {
    const layout = detailLayout(CANVAS, {
      crop: { x: 16, y: 12, width: 32, height: 12 },
      scale: 2.5,
    })

    expect(layout.region).toEqual({
      x: 0.25,
      y: 0.25,
      width: 0.5,
      height: 0.25,
    })
    expect(layout.size).toEqual({ width: 80, height: 30 })
  })

  it('refuses a crop that reaches past the picture, naming its size', () => {
    expect(() =>
      detailLayout(CANVAS, { crop: { x: 60, y: 0, width: 10, height: 10 } }),
    ).toThrow(
      new ValidationError(
        'The crop 60,0,10,10 reaches past the picture, which is 64 × 48 pixels.',
      ),
    )
  })

  it('refuses a scale that makes the preview too big or nothing at all', () => {
    expect(() => detailLayout(CANVAS, { scale: 1000 })).toThrow(
      new ValidationError(
        'The preview would be 64000 × 48000 pixels; the most is 8192 on a side. Crop it or give a smaller scale.',
      ),
    )
    expect(() => detailLayout(CANVAS, { scale: 0.001 })).toThrow(
      new ValidationError(
        'The preview would be smaller than a pixel; give a larger scale.',
      ),
    )
  })
})

describe('the grid on a preview', () => {
  it('has a line at every multiple of the spacing inside the crop, placed in the preview and labelled in the picture’s own pixels', () => {
    const lines = gridLines(
      { x: 10, y: 0, width: 20, height: 16 },
      { width: 80, height: 64 },
      8,
    )

    expect(lines).toEqual([
      { axis: 'x', at: 24, label: 16 },
      { axis: 'x', at: 56, label: 24 },
      { axis: 'y', at: 0, label: 0 },
      { axis: 'y', at: 32, label: 8 },
    ])
  })

  it('is refused when its lines would be too close to read', () => {
    expect(() =>
      gridLines({ x: 0, y: 0, width: 64, height: 48 }, CANVAS, 4),
    ).toThrow(
      new ValidationError(
        'The grid lines would be 4 pixels apart in the preview; give a spacing of at least 12, or a larger scale.',
      ),
    )
  })

  it('is part of the layout when asked', () => {
    expect(detailLayout(CANVAS, { grid: 16 }).grid).toHaveLength(4 + 3)
  })
})
