import { describe, expect, it } from 'vitest'

import { identityLut, LutFileError } from '@/features/luts/lut'
import { recipeNumbers } from '@/features/luts/recipe-numbers'
import type { RecipeStep } from '@/features/luts/recipe'
import type { SharpStep } from '@/features/pipeline/pipeline'

import { bakeRecipe, drawRecipe } from './recipe-baker.ts'

function colour(op: string, options: SharpStep['options'] = {}): RecipeStep {
  const numbers = recipeNumbers({ op, options })
  if (numbers === undefined) throw new Error(`${op} is not a recipe step.`)
  return { kind: 'colour', numbers }
}

describe('baking a recipe into a LUT', () => {
  it.each([16, 17, 33, 36, 65])(
    'gives the identity exactly on a grid of %i with no steps',
    async (size) => {
      expect(await bakeRecipe(size, [])).toEqual(identityLut(size))
    },
  )

  it('bakes grid points between two 8-bit levels to their own colour', async () => {
    const baked = await bakeRecipe(65, [
      colour('linear', { a: 0.05, b: 0 }),
      colour('linear', { a: 20, b: 0 }),
    ])
    for (const [index, value] of identityLut(65).values.entries())
      expect(baked.values[index]).toBeCloseTo(value, 6)
  })

  it('refuses a size a LUT cannot have', async () => {
    await expect(bakeRecipe(1, [])).rejects.toThrow(LutFileError)
  })
})

describe('drawing a recipe on a picture', () => {
  it('rounds only the result to 8 bits, and keeps the alpha and the pixels it was given', async () => {
    const data = Buffer.alloc(256 * 4)
    for (let level = 0; level < 256; level += 1)
      data.set([level, 255 - level, 7, level], level * 4)
    const before = Buffer.from(data)

    const drawn = await drawRecipe({ data, width: 256, height: 1 }, [
      colour('linear', { a: 0.01, b: 0 }),
      colour('linear', { a: 100, b: 0 }),
    ])

    expect(drawn).toMatchObject({ width: 256, height: 1 })
    expect(drawn.data.equals(before)).toBe(true)
    expect(data.equals(before)).toBe(true)
    expect(drawn.data).not.toBe(data)
  })
})
