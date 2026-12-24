import { recipeNumbers } from '@/features/luts/recipe-numbers'
import type { PlanRecipeStep } from '@/features/pipeline/plan/plan-steps'
import type {
  BrowserVersion,
  DrawContext,
} from '@/features/render-engine/browser-version'
import { recipePicture } from '@/features/render-engine/pictures/recipe-picture'
import type { DrawnRecipeStep } from '@/features/render-engine/pictures/recipe-picture'
import { ColourOperation } from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import {
  AT_THE_VIEW,
  blendLevel,
  drawBlended,
  NEAR_FULL_SIZE,
} from '@/features/render-engine/versions/sharp/sharp-step-version'
import type { DrawLevel } from '@/features/render-engine/versions/sharp/sharp-step-version'

function drawnStep(
  step: PlanRecipeStep,
  context: DrawContext,
  stepId: string,
): DrawnRecipeStep {
  const { blend } = step
  if (step.kind === 'lut') {
    const lut = {
      lut: context.lut(step.lut),
      path: step.lut,
      input: step.input,
    }
    return { kind: 'lut', lut, blend }
  }
  const numbers = recipeNumbers(step)
  if (numbers === undefined) {
    throw new RenderPlanError(
      `The browser does not draw ${step.op} in the recipe ${stepId} with these options.`,
    )
  }
  return { kind: 'colour', numbers, blend }
}

/** Whether a smaller picture would lose what the step depends on: which pixels pass a threshold, or a blend that jumps. */
function jumps(step: PlanRecipeStep): boolean {
  if (blendLevel(step.blend) !== undefined) return true
  if (step.kind === 'lut') return false
  return recipeNumbers(step)?.[0] === ColourOperation.Threshold
}

function drawLevelOf(steps: ReadonlyArray<PlanRecipeStep>): DrawLevel {
  return steps.some(jumps) ? NEAR_FULL_SIZE : AT_THE_VIEW
}

/** A LUT's recipe, drawn in floating point as the server bakes it (LUT lab decision 11). One with options the browser does not read as Sharp does is drawn by the server. */
export const RECIPE_VERSION: BrowserVersion = {
  accepts(step) {
    if (step.kind !== 'recipe') return false
    return step.steps.every(
      (held) => held.kind === 'lut' || recipeNumbers(held) !== undefined,
    )
  },
  draw({ step, stepId }, input, context) {
    if (step.kind !== 'recipe') {
      throw new RenderPlanError(`${stepId} is not a recipe.`)
    }
    return drawBlended(input, context, {
      stepId,
      blend: undefined,
      drawLevel: drawLevelOf(step.steps),
      draw: (picture, at) =>
        recipePicture(
          picture,
          step.steps.map((held) => drawnStep(held, at, stepId)),
        ),
    })
  },
}
