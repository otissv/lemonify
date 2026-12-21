import { describe, expect, it } from 'vitest'

import type { Mask, MaskStep } from './mask'
import { maskCoverage } from './mask-coverage'
import type { MaskInputs } from './mask-coverage'

const SPACE = { width: 10, height: 10 }
const ONE = { x: 1, y: 1 }
const BOX = { left: 0, top: 0, right: 10, bottom: 10 }
const NO_INPUTS: MaskInputs = { images: new Map() }
const SOURCE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10'

function mask(steps: MaskStep[], density = 100): Mask {
  return { density, steps }
}

function rect(
  from: [number, number],
  to: [number, number],
  mode: 'add' | 'subtract' | 'intersect' = 'add',
  strength = 100,
): MaskStep {
  return { op: 'shape', mode, strength, shape: { kind: 'rectangle', from, to } }
}

function at(coverage: Uint8Array, x: number, y: number, width = 10): number {
  return coverage[y * width + x] ?? -1
}

function covered(
  steps: MaskStep[],
  inputs = NO_INPUTS,
  density = 100,
): Uint8Array {
  return maskCoverage(mask(steps, density), SPACE, inputs, ONE, BOX)
}

/** A 2×1 image, its left pixel white and its right pixel black and half transparent. */
const TWO: MaskInputs = {
  images: new Map([
    [
      SOURCE,
      {
        width: 2,
        height: 1,
        data: new Uint8Array([255, 255, 255, 255, 0, 0, 0, 128]),
      },
    ],
  ]),
}

describe('a mask as a greyscale picture (masks decisions 8, 9 and 13)', () => {
  it('is the size asked for, black where nothing shows and white where a shape is', () => {
    const coverage = covered([rect([2, 2], [6, 6])])

    expect(coverage).toHaveLength(100)
    expect(at(coverage, 3, 3)).toBe(255)
    expect(at(coverage, 0, 0)).toBe(0)
    expect(covered([])).toEqual(new Uint8Array(100))
  })

  it('inverts over the whole of its space, feathers, grows and shrinks as a selection does', () => {
    const inverted = covered([rect([2, 2], [6, 6]), { op: 'invert' }])
    expect(at(inverted, 3, 3)).toBe(0)
    expect(at(inverted, 9, 9)).toBe(255)

    const feathered = covered([
      rect([0, 0], [5, 10]),
      { op: 'feather', radius: 2 },
    ])
    expect(at(feathered, 4, 5)).toBeGreaterThan(at(feathered, 5, 5))
    expect(at(feathered, 4, 5)).toBeLessThan(255)
    expect(at(feathered, 5, 5)).toBeGreaterThan(0)

    expect(
      at(covered([rect([2, 2], [6, 6]), { op: 'grow', by: 1 }]), 1, 3),
    ).toBe(255)
    expect(
      at(covered([rect([2, 2], [6, 6]), { op: 'grow', by: -1 }]), 2, 3),
    ).toBe(0)
  })

  it('refines its edge as Select and Mask does: smooth, contrast and shift edge (decision 13)', () => {
    const soft: MaskStep[] = [
      rect([0, 0], [5, 10]),
      { op: 'feather', radius: 2 },
    ]
    const hard = covered([...soft, { op: 'contrast', amount: 100 }])
    expect(at(hard, 4, 5)).toBe(255)
    expect(at(hard, 5, 5)).toBe(0)

    const shifted = covered([...soft, { op: 'shift-edge', by: 50 }])
    expect(at(shifted, 5, 5)).toBeGreaterThan(at(covered(soft), 5, 5))

    const spur = covered([
      rect([0, 0], [5, 10]),
      rect([5, 5], [6, 6]),
      { op: 'smooth', radius: 2 },
    ])
    expect(at(spur, 5, 5)).toBe(0)
    expect(at(spur, 2, 5)).toBe(255)
  })

  it('blurs by its radius, softening more than a feather of the same radius', () => {
    const edge = [rect([0, 0], [5, 10])]
    const blurred = covered([...edge, { op: 'blur', radius: 2 }])
    const feathered = covered([...edge, { op: 'feather', radius: 2 }])

    expect(at(blurred, 3, 5)).toBeLessThan(at(feathered, 3, 5))
  })

  it('shows a linear gradient fully at its start and not at all at its end', () => {
    const coverage = covered([
      {
        op: 'gradient',
        mode: 'add',
        strength: 100,
        gradient: { type: 'linear', from: [0, 0], to: [10, 0] },
      },
    ])

    expect(at(coverage, 0, 5)).toBeGreaterThan(240)
    expect(at(coverage, 4, 5)).toBeGreaterThan(at(coverage, 6, 5))
    expect(at(coverage, 9, 5)).toBeLessThan(15)
  })

  it('shows a radial gradient fully at its centre, fading out to its radius', () => {
    const coverage = covered([
      {
        op: 'gradient',
        mode: 'add',
        strength: 100,
        gradient: { type: 'radial', from: [5, 5], to: [9, 5] },
      },
    ])

    expect(at(coverage, 5, 5)).toBeGreaterThan(200)
    expect(at(coverage, 5, 0)).toBe(0)
    expect(at(coverage, 6, 5)).toBe(at(coverage, 5, 6))
  })

  it('takes a gradient away from what is shown', () => {
    const coverage = covered([
      { op: 'invert' },
      {
        op: 'gradient',
        mode: 'subtract',
        strength: 100,
        gradient: { type: 'linear', from: [0, 0], to: [10, 0] },
      },
    ])

    expect(at(coverage, 0, 5)).toBeLessThan(15)
    expect(at(coverage, 9, 5)).toBeGreaterThan(240)
  })

  it("uses an image's brightness or its transparency, placed like a layer (decision 12)", () => {
    const stretched = {
      sourceId: SOURCE,
      fit: 'stretch',
      anchor: 'centre',
      x: 0,
      y: 0,
      scale: 100,
      rotation: 0,
    } as const
    const bright = covered(
      [
        {
          op: 'image',
          mode: 'add',
          strength: 100,
          image: { ...stretched, channel: 'brightness' },
        },
      ],
      TWO,
    )
    const alpha = covered(
      [
        {
          op: 'image',
          mode: 'add',
          strength: 100,
          image: { ...stretched, channel: 'alpha' },
        },
      ],
      TWO,
    )

    expect(at(bright, 0, 5)).toBe(255)
    expect(at(bright, 9, 5)).toBe(0)
    expect(at(alpha, 0, 5)).toBe(255)
    expect(at(alpha, 9, 5)).toBe(128)
  })

  it('places an image by its fit, anchor, offset, scale and rotation, showing nothing beyond it', () => {
    const placed = {
      sourceId: SOURCE,
      channel: 'alpha',
      fit: 'original',
      anchor: 'northwest',
      x: 3,
      y: 4,
      scale: 100,
      rotation: 0,
    } as const
    const coverage = covered(
      [{ op: 'image', mode: 'add', strength: 100, image: placed }],
      TWO,
    )
    expect(at(coverage, 3, 4)).toBe(255)
    expect(at(coverage, 2, 4)).toBe(0)
    expect(at(coverage, 3, 5)).toBe(0)

    const doubled = covered(
      [
        {
          op: 'image',
          mode: 'add',
          strength: 100,
          image: { ...placed, scale: 200 },
        },
      ],
      TWO,
    )
    expect(at(doubled, 3, 5)).toBe(255)
    expect(at(doubled, 6, 5)).toBe(128)
    expect(at(doubled, 7, 4)).toBe(0)

    const turned = covered(
      [
        {
          op: 'image',
          mode: 'add',
          strength: 100,
          image: {
            ...placed,
            fit: 'stretch',
            anchor: 'centre',
            x: 0,
            y: 0,
            rotation: 90,
          },
        },
      ],
      TWO,
    )
    expect(at(turned, 5, 0)).toBe(255)
    expect(at(turned, 5, 9)).toBe(128)
  })

  it('refuses to work out a mask whose image was not given', () => {
    expect(() =>
      covered([
        {
          op: 'image',
          mode: 'add',
          strength: 100,
          image: {
            sourceId: SOURCE,
            channel: 'alpha',
            fit: 'inside',
            anchor: 'centre',
            x: 0,
            y: 0,
            scale: 100,
            rotation: 0,
          },
        },
      ]),
    ).toThrow(/image/)
  })

  it('lays its painting over the mask at its place in the list, by its grey and its transparency', () => {
    const painting = {
      left: 0,
      top: 0,
      width: 10,
      height: 10,
      data: new Uint8Array(400),
    }
    painting.data.set([128, 128, 128, 255], (5 * 10 + 1) * 4)
    painting.data.set([0, 0, 0, 255], (5 * 10 + 7) * 4)
    painting.data.set([255, 255, 255, 128], (5 * 10 + 2) * 4)
    const coverage = covered([rect([5, 0], [10, 10]), { op: 'painting' }], {
      images: new Map(),
      painting,
    })

    expect(at(coverage, 1, 5)).toBe(128)
    expect(at(coverage, 7, 5)).toBe(0)
    expect(at(coverage, 2, 5)).toBe(128)
    expect(at(coverage, 6, 5)).toBe(255)
    expect(() => covered([{ op: 'painting' }])).toThrow(/painting/)
  })

  it('applies levels and curves to the greys', () => {
    const half = [
      { op: 'invert' },
      {
        op: 'gradient',
        mode: 'intersect',
        strength: 100,
        gradient: { type: 'linear', from: [0, 0], to: [10, 0] },
      },
    ] satisfies MaskStep[]
    const before = covered(half)
    const levelled = covered([
      ...half,
      {
        op: 'levels',
        inputBlack: 0,
        inputWhite: 255,
        gamma: 1,
        outputBlack: 100,
        outputWhite: 200,
      },
    ])
    expect(at(levelled, 0, 5)).toBeGreaterThan(190)
    expect(at(levelled, 0, 5)).toBeLessThanOrEqual(200)
    expect(at(levelled, 9, 5)).toBeGreaterThanOrEqual(100)

    const darker = covered([
      ...half,
      {
        op: 'levels',
        inputBlack: 0,
        inputWhite: 255,
        gamma: 0.5,
        outputBlack: 0,
        outputWhite: 255,
      },
    ])
    expect(at(darker, 5, 5)).toBeLessThan(at(before, 5, 5))

    const flipped = covered([
      ...half,
      {
        op: 'curves',
        points: [
          [0, 255],
          [255, 0],
        ],
      },
    ])
    expect(at(flipped, 0, 5)).toBe(255 - at(before, 0, 5))
    const kept = covered([
      ...half,
      {
        op: 'curves',
        points: [
          [0, 0],
          [255, 255],
        ],
      },
    ])
    expect(kept).toEqual(before)
  })

  it('hides less as its density goes down, and nothing at density 0', () => {
    const steps = [rect([0, 0], [5, 10])]

    expect(at(covered(steps, NO_INPUTS, 70), 9, 5)).toBe(77)
    expect(at(covered(steps, NO_INPUTS, 70), 1, 5)).toBe(255)
    expect(covered(steps, NO_INPUTS, 0)).toEqual(new Uint8Array(100).fill(255))
  })

  it('gives the same numbers for a part of the mask whichever box it is asked for in, at any scale', () => {
    const steps = [
      rect([2, 2], [8, 8]),
      { op: 'feather', radius: 2 },
      { op: 'blur', radius: 1 },
    ] satisfies MaskStep[]
    const scale = { x: 2, y: 2 }
    const whole = maskCoverage(mask(steps), SPACE, NO_INPUTS, scale, {
      left: 0,
      top: 0,
      right: 20,
      bottom: 20,
    })
    const part = maskCoverage(mask(steps), SPACE, NO_INPUTS, scale, {
      left: 6,
      top: 6,
      right: 12,
      bottom: 12,
    })

    for (let y = 0; y < 6; y += 1)
      for (let x = 0; x < 6; x += 1)
        expect(part[y * 6 + x]).toBe(whole[(y + 6) * 20 + x + 6])
  })
})

describe("a mask part's strength (masks decision 18)", () => {
  it('joins a shape, a gradient and an image only as strongly as asked', () => {
    const shape = covered([rect([2, 2], [6, 6], 'add', 25)])
    const gradient = covered([
      {
        op: 'gradient',
        mode: 'add',
        strength: 50,
        gradient: { type: 'linear', from: [0, 0], to: [10, 0] },
      },
    ])
    const image = covered(
      [
        {
          op: 'image',
          mode: 'add',
          strength: 50,
          image: {
            sourceId: SOURCE,
            channel: 'brightness',
            fit: 'stretch',
            anchor: 'centre',
            x: 0,
            y: 0,
            scale: 100,
            rotation: 0,
          },
        },
      ],
      TWO,
    )

    expect(at(shape, 3, 3)).toBe(64)
    expect(at(gradient, 0, 5)).toBe(Math.round(0.95 * 0.5 * 255))
    expect(at(image, 2, 5)).toBe(128)
  })
})
