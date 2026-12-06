import { describe, expect, it } from 'vitest'

import {
  MAX_MASK_IMAGES,
  MAX_MASK_STEPS,
} from '@/features/pipeline/pipeline-limits'

import { MaskSchema, maskProblem } from './mask'

const RECT = {
  op: 'shape',
  mode: 'add',
  shape: { kind: 'rectangle', from: [0, 0], to: [4, 4] },
} as const
const IMAGE = {
  op: 'image',
  mode: 'add',
  image: {
    sourceId: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10',
    channel: 'brightness',
  },
} as const

describe('the mask format (masks decisions 4, 8 and 13)', () => {
  it('accepts every kind of part, the adjustments and a painting', () => {
    const mask = MaskSchema.parse({
      density: 70,
      painting: { head: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a11', count: 3 },
      steps: [
        RECT,
        {
          op: 'shape',
          mode: 'subtract',
          shape: { kind: 'ellipse', centre: [2, 2], radii: [1, 1] },
        },
        {
          op: 'shape',
          mode: 'add',
          shape: {
            kind: 'lasso',
            points: [
              [0, 0],
              [3, 0],
              [0, 3],
            ],
          },
        },
        {
          op: 'gradient',
          mode: 'intersect',
          gradient: { type: 'linear', from: [0, 0], to: [10, 0] },
        },
        {
          op: 'gradient',
          mode: 'add',
          gradient: { type: 'radial', from: [5, 5], to: [9, 5] },
        },
        IMAGE,
        { op: 'painting' },
        { op: 'invert' },
        { op: 'feather', radius: 2 },
        { op: 'grow', by: -1 },
        { op: 'blur', radius: 3 },
        {
          op: 'levels',
          inputBlack: 10,
          inputWhite: 240,
          gamma: 1.2,
          outputBlack: 0,
          outputWhite: 255,
        },
        {
          op: 'curves',
          points: [
            [0, 0],
            [128, 200],
            [255, 255],
          ],
        },
      ],
    })

    expect(mask.steps).toHaveLength(13)
    expect(mask.steps[5]).toMatchObject({
      image: {
        fit: 'inside',
        anchor: 'centre',
        x: 0,
        y: 0,
        scale: 100,
        rotation: 0,
      },
    })
  })

  it('fills in density 100 and allows a mask with no steps, which hides everything', () => {
    expect(MaskSchema.parse({ steps: [] })).toEqual({ density: 100, steps: [] })
  })

  it('refuses bad values, naming the field', () => {
    const cases: Array<[unknown, RegExp]> = [
      [{ steps: [], density: 101 }, /^density: /],
      [{ steps: [{ op: 'blur', radius: 0 }] }, /^steps\.0\.radius: /],
      [
        {
          steps: [
            {
              op: 'gradient',
              mode: 'add',
              gradient: { type: 'linear', from: [1, 1], to: [1, 1] },
            },
          ],
        },
        /^steps\.0\.gradient: A gradient needs two different points\./,
      ],
      [
        {
          steps: [
            {
              op: 'levels',
              inputBlack: 200,
              inputWhite: 100,
              gamma: 1,
              outputBlack: 0,
              outputWhite: 255,
            },
          ],
        },
        /^steps\.0: The input black point must be below the input white point\./,
      ],
      [
        {
          steps: [
            {
              op: 'curves',
              points: [
                [0, 0],
                [0, 255],
              ],
            },
          ],
        },
        /^steps\.0\.points: /,
      ],
      [{ steps: [{ op: 'curves', points: [[0, 0]] }] }, /^steps\.0\.points: /],
      [
        { steps: [{ ...IMAGE, image: { ...IMAGE.image, channel: 'red' } }] },
        /^steps\.0\.image\.channel: /,
      ],
      [
        { steps: [{ op: 'painting' }] },
        /^painting: A mask with a painting step needs a painting\./,
      ],
      [
        {
          steps: [{ op: 'painting' }, { op: 'painting' }],
          painting: { head: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a11', count: 1 },
        },
        /^steps: A mask can be painted at one place in its list only\./,
      ],
      [
        { steps: Array.from({ length: MAX_MASK_STEPS + 1 }, () => RECT) },
        /^steps: A mask can have at most/,
      ],
      [
        { steps: Array.from({ length: MAX_MASK_IMAGES + 1 }, () => IMAGE) },
        /^steps: A mask can use at most/,
      ],
      [{ steps: [], extra: 1 }, /^mask: /],
    ]
    for (const [candidate, message] of cases) {
      expect(maskProblem(candidate)).toMatch(message)
    }
    expect(maskProblem({ steps: [RECT] })).toBeUndefined()
  })
})
