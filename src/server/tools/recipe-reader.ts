import { readFile } from 'node:fs/promises'

import { decodeLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'
import type { RecipeStep } from '@/features/luts/recipe'
import { recipeNumbers } from '@/features/luts/recipe-numbers'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { SharpStep } from '@/features/pipeline/pipeline'
import type { PlanEngineStep } from '@/features/pipeline/plan/plan-steps'
import { readTintColour } from '@/lib/images/sharp/blend-tint'
import { sharpOpSchema } from '@/lib/images/sharp/ops'

import { plainReason, RenderError } from './render-error.ts'

/** The step with a tint's colour as numbers, since Sharp reads more ways of writing one than `recipeNumbers` does. */
async function withReadColour(step: SharpStep): Promise<SharpStep> {
  if (step.op !== 'tint') return step
  const parsed = sharpOpSchema.safeParse({ ...step.options, op: step.op })
  if (!parsed.success || parsed.data.op !== 'tint') return step
  try {
    const colour = await readTintColour(parsed.data.colour)
    return { ...step, options: { ...step.options, colour } }
  } catch {
    // Not a colour Sharp reads, so `recipeNumbers` turns it down as well.
    return step
  }
}

async function readLut(file: string): Promise<Lut> {
  try {
    return decodeLut(await readFile(file))
  } catch (error) {
    throw new RenderError(`A LUT could not be read: ${plainReason(error)}`, {
      cause: error,
    })
  }
}

/** A planned step as a recipe runs it, its LUT read from its file; undefined for a step, or options, a recipe cannot hold. */
export async function readRecipeStep(
  step: PlanEngineStep,
): Promise<RecipeStep | undefined> {
  if (step.kind === 'lut') {
    const { input, blend } = step
    return { kind: 'lut', lut: await readLut(step.lut), input, blend }
  }
  if (step.kind !== PipelineStepKind.Sharp) return undefined
  const numbers = recipeNumbers(await withReadColour(step))
  if (numbers === undefined) return undefined
  return { kind: 'colour', numbers, blend: step.blend }
}
