import type { Lut } from '@/features/luts/lut'
import { lookUpColour } from '@/features/luts/lut-lookup'
import type { LutInput } from '@/features/luts/lut-lookup'
import { blendOver, colourChange } from '@/features/luts/recipe-colour'
import type { ColourChange, RecipeColour } from '@/features/luts/recipe-colour'
import { isDefaultBlend } from '@/features/pipeline/step-blend'
import type { StepBlend } from '@/features/pipeline/step-blend'

/** One step of a recipe, read and ready to run: a colour step's numbers (`recipeNumbers`), or a LUT. */
export type RecipeStep =
  | { kind: 'colour'; numbers: ReadonlyArray<number>; blend?: StepBlend }
  | { kind: 'lut'; lut: Lut; input: LutInput; blend?: StepBlend }

const RGB = 3

function changeOf(step: RecipeStep): ColourChange {
  const change: ColourChange =
    step.kind === 'colour'
      ? colourChange(step.numbers)
      : (colour) => lookUpColour(step.lut, step.input, colour)
  const { blend } = step
  if (blend === undefined || isDefaultBlend(blend)) return change
  const before: RecipeColour = [0, 0, 0]
  return (colour) => {
    before[0] = colour[0]
    before[1] = colour[1]
    before[2] = colour[2]
    change(colour)
    blendOver(before, colour, blend)
  }
}

/** Held to a colour a picture can show; a value that is not a number is black, as the engines write it. */
function shown(value: number): number {
  return value > 0 ? Math.min(value, 1) : 0
}

/**
 * Runs a LUT's recipe on sRGB colours in place (LUT lab decision 11): each
 * colour goes through every step in floating point, below 0 and above 1 if a
 * step takes it there, and only the result is held to 0 to 1. `stride` is
 * how many values each colour takes; those past blue are left as they are.
 */
export function applyRecipe(
  values: Float32Array,
  steps: ReadonlyArray<RecipeStep>,
  stride: number = RGB,
): void {
  const changes = steps.map(changeOf)
  const colour: RecipeColour = [0, 0, 0]
  for (let at = 0; at < values.length; at += stride) {
    colour[0] = values[at] ?? 0
    colour[1] = values[at + 1] ?? 0
    colour[2] = values[at + 2] ?? 0
    for (const change of changes) change(colour)
    values[at] = shown(colour[0])
    values[at + 1] = shown(colour[1])
    values[at + 2] = shown(colour[2])
  }
}
