import { describe, expect, it } from 'vitest'

import { maskStepLabel, maskSummary } from './mask-summary'

describe('the name of each mask step', () => {
  it('names the part and how it joins, with its amount', () => {
    expect(
      maskStepLabel({
        op: 'shape',
        mode: 'add',
        shape: { kind: 'ellipse', centre: [1, 1], radii: [1, 1] },
      }),
    ).toBe('Ellipse')
    expect(
      maskStepLabel({
        op: 'shape',
        mode: 'intersect',
        shape: {
          kind: 'lasso',
          points: [
            [0, 0],
            [1, 0],
            [0, 1],
          ],
        },
      }),
    ).toBe('Lasso · intersect')
    expect(
      maskStepLabel({
        op: 'shape',
        mode: 'add',
        shape: { kind: 'area', area: { top: 0, rows: [[0, 1]] } },
      }),
    ).toBe('Magic wand area')
    expect(
      maskStepLabel({
        op: 'gradient',
        mode: 'add',
        gradient: { type: 'radial', from: [0, 0], to: [1, 1] },
      }),
    ).toBe('Radial gradient')
    expect(
      maskStepLabel({
        op: 'image',
        mode: 'subtract',
        image: {
          sourceId: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10',
          channel: 'alpha',
          fit: 'inside',
          anchor: 'centre',
          x: 0,
          y: 0,
          scale: 100,
          rotation: 0,
        },
      }),
    ).toBe('Image transparency · subtract')
    expect(maskStepLabel({ op: 'grow', by: -2 })).toBe('Shrink 2 px')
    expect(maskStepLabel({ op: 'grow', by: 2 })).toBe('Grow 2 px')
    expect(maskStepLabel({ op: 'blur', radius: 1.5 })).toBe('Blur 1.5 px')
    expect(
      maskStepLabel({
        op: 'levels',
        inputBlack: 0,
        inputWhite: 255,
        gamma: 1,
        outputBlack: 0,
        outputWhite: 255,
      }),
    ).toBe('Levels')
    expect(
      maskStepLabel({
        op: 'curves',
        points: [
          [0, 0],
          [255, 255],
        ],
      }),
    ).toBe('Curves')
    expect(maskStepLabel({ op: 'painting' })).toBe('Painting')
  })
})

describe('the line under a mask layer', () => {
  it('says how many steps make it, and its density when below 100%', () => {
    expect(maskSummary({ density: 100, steps: [] })).toBe('Hides everything')
    expect(maskSummary({ density: 100, steps: [{ op: 'invert' }] })).toBe(
      '1 mask step',
    )
    expect(
      maskSummary({ density: 40, steps: [{ op: 'invert' }, { op: 'invert' }] }),
    ).toBe('2 mask steps · density 40%')
  })
})
