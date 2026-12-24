import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { encodeLut, identityLut } from '@/features/luts/lut'
import { createSharpStep } from '@/features/pipeline/pipeline'
import type { PlanRecipeStep } from '@/features/pipeline/plan/plan-steps'

import { EngineTargetKind, SharpImageEngine } from './image-engine.ts'
import { RenderError } from './render-error.ts'

const LEVELS = 256

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-recipe-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

/** A ramp of every grey level, half see-through, and what the engine makes of it. */
async function drawn(
  ...steps: PlanRecipeStep[]
): Promise<{ before: Buffer; after: Buffer }> {
  const before = Buffer.alloc(LEVELS * 4)
  for (let level = 0; level < LEVELS; level += 1)
    before.set([level, level, level, 128], level * 4)
  const input = path.join(directory, 'in.png')
  const output = path.join(directory, 'out.png')
  await sharp(before, { raw: { width: LEVELS, height: 1, channels: 4 } })
    .png()
    .toFile(input)
  await new SharpImageEngine().render({
    input: { kind: 'file', path: input },
    steps: [{ kind: 'recipe', steps }],
    target: { kind: EngineTargetKind.Intermediate },
    output,
  })
  return { before, after: await sharp(output).ensureAlpha().raw().toBuffer() }
}

describe('a recipe drawn by the server (LUT lab decision 11)', () => {
  it('gives every level back through steps 8-bit pictures would lose it in, with its alpha', async () => {
    const lut = path.join(directory, 'identity.lut')
    await writeFile(lut, encodeLut(identityLut(9)))

    const { before, after } = await drawn(
      createSharpStep('linear', { a: 0.02, b: 0 }),
      { kind: 'lut', lut, input: 'linear' },
      createSharpStep('linear', { a: 50, b: 0 }),
    )

    expect(after.equals(before)).toBe(true)
  })

  it('refuses a recipe with a step it cannot hold', async () => {
    await expect(drawn(createSharpStep('blur', { sigma: 2 }))).rejects.toThrow(
      RenderError,
    )
  })
})
