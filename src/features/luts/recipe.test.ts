import { describe, expect, it } from 'vitest'

import { identityLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'
import { LutInput } from '@/features/luts/lut-lookup'
import { applyRecipe } from '@/features/luts/recipe'
import type { RecipeStep } from '@/features/luts/recipe'
import { recipeNumbers } from '@/features/luts/recipe-numbers'
import { LAYER_BLENDS } from '@/features/pipeline/layer'
import type { SharpStep } from '@/features/pipeline/pipeline'
import type { StepBlend } from '@/features/pipeline/step-blend'

function colour(
  op: string,
  options: SharpStep['options'] = {},
  blend?: StepBlend,
): RecipeStep {
  const numbers = recipeNumbers({ op, options })
  if (numbers === undefined) throw new Error(`${op} is not a recipe step.`)
  return { kind: 'colour', numbers, blend }
}

function lut(table: Lut, input: LutInput = LutInput.Srgb): RecipeStep {
  return { kind: 'lut', lut: table, input }
}

function made(
  from: ReadonlyArray<number>,
  ...steps: RecipeStep[]
): ReadonlyArray<number> {
  const values = Float32Array.from(from)
  applyRecipe(values, steps)
  return [...values]
}

function expectClose(
  actual: ReadonlyArray<number>,
  expected: ReadonlyArray<number>,
  digits = 5,
): void {
  expect(actual).toHaveLength(expected.length)
  for (const [index, value] of expected.entries())
    expect(actual[index]).toBeCloseTo(value, digits)
}

const RAMP = Array.from({ length: 1024 }, (_, index) => index / 1023).flatMap(
  (value) => [value, value, value],
)

const ORANGE = [0.9, 0.5, 0.2]

describe('running a recipe in floating point', () => {
  it('leaves every colour as it is with no steps', () => {
    expectClose(made(RAMP), RAMP, 7)
  })

  it('takes a smooth ramp through stacked steps without the jumps 8-bit steps leave', () => {
    const ramp = made(
      RAMP,
      colour('linear', { a: 0.1, b: 0 }),
      colour('gamma', { gamma: 2, gammaOut: 1 }),
      colour('gamma', { gamma: 1, gammaOut: 2 }),
      colour('linear', { a: 10, b: 0 }),
    )
    expectClose(ramp, RAMP)
  })

  it.each([
    { name: 'above 1', there: 4, back: 0.25 },
    { name: 'below 0', there: -1, back: -1 },
  ])('keeps values $name between steps until the end', ({ there, back }) => {
    const ramp = made(
      RAMP,
      colour('linear', { a: there, b: 0 }),
      colour('linear', { a: back, b: 0 }),
    )
    expectClose(ramp, RAMP)
  })

  it.each([
    colour('gamma', { gamma: 1.5, gammaOut: 1 }),
    colour('greyscale'),
    colour('modulate', { saturation: 0.5 }),
    colour('tint', { colour: '#2f80c0' }),
  ])(
    'stays finite for colours far outside 0 to 1, and gives them back held',
    (step) => {
      const values = made(
        [-3, 0.5, 9],
        colour('linear', { a: 2, b: -40 }),
        step,
      )
      for (const value of values) {
        expect(value).toBeGreaterThanOrEqual(0)
        expect(value).toBeLessThanOrEqual(1)
      }
    },
  )

  it('holds the result to 0 to 1 at the end', () => {
    expect(
      made([0.25, 0.5, 0.75], colour('linear', { a: 4, b: -255 })),
    ).toEqual([0, 1, 1])
  })

  it('does each colour step as its formula says', () => {
    expectClose(made(ORANGE, colour('negate')), [0.1, 0.5, 0.8])
    expectClose(
      made(ORANGE, colour('negate', { alpha: true })),
      [0.1, 0.5, 0.8],
    )
    expectClose(
      made(ORANGE, colour('linear', { a: [1, 0.5, 2], b: [0, 51, -25.5] })),
      [0.9, 0.45, 0.3],
    )
    expectClose(
      made(
        ORANGE,
        colour('recomb', {
          matrix: [
            [0, 0, 1],
            [0, 1, 0],
            [0.5, 0.5, 0],
          ],
        }),
      ),
      [0.2, 0.5, 0.7],
    )
    expect(made(ORANGE, colour('threshold', { threshold: 128 }))).toEqual([
      1, 1, 0,
    ])
    expectClose(
      made(ORANGE, colour('gamma', { gamma: 2, gammaOut: 1 })),
      [0.81, 0.25, 0.04],
    )
  })

  it('counts a value as at least the threshold when its 8-bit level is', () => {
    for (let level = 0; level < 256; level += 1) {
      const [value] = made(
        [level / 255, 0, 0],
        colour('threshold', { threshold: 77 }),
      )
      expect(value).toBe(level >= 77 ? 1 : 0)
    }
  })

  it('turns greys to the same grey, and a hue turned all the way round back to itself', () => {
    expectClose(made([0.3, 0.3, 0.3], colour('greyscale')), [0.3, 0.3, 0.3], 4)
    const half = colour('modulate', { hue: 180 })
    expectClose(made(ORANGE, half, half), ORANGE, 3)
  })

  it('mixes a tint in by its strength', () => {
    const full = made(ORANGE, colour('tint', { colour: '#2f80c0' }))
    const half = made(ORANGE, colour('tint', { colour: '#2f80c080' }))
    const strength = 128 / 255
    expectClose(
      half,
      ORANGE.map(
        (value, index) => value + ((full[index] ?? 0) - value) * strength,
      ),
    )
  })

  it('looks colours up in a LUT without rounding, keeping what the LUT gives past 1', () => {
    const bright = identityLut(5)
    for (const [index, value] of bright.values.entries())
      bright.values[index] = value * 3
    expectClose(
      made(RAMP, lut(bright), colour('linear', { a: 1 / 3, b: 0 })),
      RAMP,
    )
    expectClose(made(RAMP, lut(identityLut(3), LutInput.Linear)), RAMP)
  })

  it('mixes a step over the colour before it by its opacity, without holding either', () => {
    const doubled = colour(
      'linear',
      { a: 3, b: 0 },
      { mode: 'normal', opacity: 50 },
    )
    expectClose(made(RAMP, doubled, colour('linear', { a: 0.5, b: 0 })), RAMP)
  })

  it.each(LAYER_BLENDS)(
    'blends by %s and stays finite outside 0 to 1',
    (mode) => {
      const step = colour('linear', { a: 5, b: -200 }, { mode, opacity: 60 })
      for (const value of made([...RAMP, -1, 0, 2], step, step)) {
        expect(Number.isFinite(value)).toBe(true)
      }
    },
  )

  it('leaves the alpha of RGBA colours as it is', () => {
    const values = Float32Array.from([1, 0, 0, 0.25, 0, 1, 0, 0.5])
    applyRecipe(values, [colour('negate')], 4)
    expect([...values]).toEqual([0, 1, 1, 0.25, 1, 0, 1, 0.5])
  })
})

describe('what a recipe can hold', () => {
  it.each<Pick<SharpStep, 'op' | 'options'>>([
    { op: 'blur', options: { sigma: 2 } },
    { op: 'opacity', options: { percent: 50 } },
    { op: 'modulate', options: { hue: 10.5 } },
    { op: 'linear', options: { a: [1, 2, 3, 4], b: [0, 0, 0, 0] } },
    { op: 'linear', options: { a: 'much' } },
  ])('turns down $op with $options', (step) => {
    expect(recipeNumbers(step)).toBeUndefined()
  })

  it('keeps a step whose options change nothing, for its blend', () => {
    expectClose(made(ORANGE, colour('modulate')), ORANGE, 7)
    expectClose(
      made(ORANGE, colour('modulate', {}, { mode: 'multiply', opacity: 100 })),
      [0.81, 0.25, 0.04],
    )
  })
})
