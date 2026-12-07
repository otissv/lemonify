import { describe, expect, it } from 'vitest'

import type { MaskStep } from './mask'
import { maskStepLabel, maskSummary } from './mask-summary'

describe('the name of each mask step', () => {
  it('names the part and how it joins, with its amount', () => {
    expect(
      maskStepLabel({
        op: 'shape',
        mode: 'add',
        strength: 100,
        shape: { kind: 'ellipse', centre: [1, 1], radii: [1, 1] },
      }),
    ).toBe('Ellipse')
    expect(
      maskStepLabel({
        op: 'shape',
        mode: 'intersect',
        strength: 100,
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
        strength: 100,
        shape: { kind: 'area', area: { top: 0, rows: [[0, 1]] } },
      }),
    ).toBe('Magic wand area')
    expect(
      maskStepLabel({
        op: 'gradient',
        mode: 'add',
        strength: 100,
        gradient: { type: 'radial', from: [0, 0], to: [1, 1] },
      }),
    ).toBe('Radial gradient')
    expect(
      maskStepLabel({
        op: 'image',
        mode: 'subtract',
        strength: 100,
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
    expect(maskStepLabel({ op: 'smooth', radius: 2 })).toBe('Smooth 2 px')
    expect(maskStepLabel({ op: 'contrast', amount: 40 })).toBe('Contrast 40%')
    expect(maskStepLabel({ op: 'shift-edge', by: 25 })).toBe('Shift edge +25%')
    expect(maskStepLabel({ op: 'shift-edge', by: -25 })).toBe('Shift edge -25%')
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

describe("a part's strength in its name (masks decision 18)", () => {
  it('is named only below 100%', () => {
    const shape: MaskStep = {
      op: 'shape',
      mode: 'subtract',
      strength: 40,
      shape: { kind: 'rectangle', from: [0, 0], to: [4, 4] },
    }

    expect(maskStepLabel(shape)).toBe('Rectangle · subtract · 40%')
    expect(maskStepLabel({ ...shape, mode: 'add' })).toBe('Rectangle · 40%')
    expect(maskStepLabel({ ...shape, strength: 100 })).toBe(
      'Rectangle · subtract',
    )
  })
})
