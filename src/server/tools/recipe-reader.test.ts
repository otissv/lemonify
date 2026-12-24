import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { encodeLut, identityLut } from '@/features/luts/lut'
import { createSharpStep } from '@/features/pipeline/pipeline'

import { readRecipeStep } from './recipe-reader.ts'
import { RenderError } from './render-error.ts'

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-recipe-reader-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

describe('reading a planned step of a recipe', () => {
  it('reads a LUT from its file, with how it is applied', async () => {
    const lut = path.join(directory, 'one.lut')
    await writeFile(lut, encodeLut(identityLut(3)))
    const blend = { mode: 'normal' as const, opacity: 40 }

    expect(
      await readRecipeStep({ kind: 'lut', lut, input: 'linear', blend }),
    ).toEqual({ kind: 'lut', lut: identityLut(3), input: 'linear', blend })
  })

  it.each(['missing.lut', 'broken.lut'])(
    'says a LUT could not be read: %s',
    async (name) => {
      await writeFile(path.join(directory, 'broken.lut'), 'not a LUT')
      const lut = path.join(directory, name)
      await expect(
        readRecipeStep({ kind: 'lut', lut, input: 'srgb' }),
      ).rejects.toThrow(RenderError)
    },
  )

  it('turns down a tint in a colour Sharp does not read, and a step that is not a colour change', async () => {
    expect(
      await readRecipeStep(createSharpStep('tint', { colour: 'no colour' })),
    ).toBeUndefined()
    expect(await readRecipeStep(createSharpStep('blur'))).toBeUndefined()
    expect(await readRecipeStep({ kind: 'scale', factor: 2 })).toBeUndefined()
  })
})
