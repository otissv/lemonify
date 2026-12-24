import { LAYER_BLENDS } from '@/features/pipeline/layer'
import { isDefaultBlend } from '@/features/pipeline/step-blend'
import type { StepBlend } from '@/features/pipeline/step-blend'
import { nodeKey } from '@/features/render-engine/passes/node-key'
import { colourPicture } from '@/features/render-engine/pictures/colour-picture'
import { sharedPicture } from '@/features/render-engine/pictures/level-picture'
import type { LevelPicture } from '@/features/render-engine/pictures/level-picture'
import { lutPicture } from '@/features/render-engine/pictures/lut-picture'
import type { DrawnLut } from '@/features/render-engine/pictures/lut-picture'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { PassNode } from '@/features/render-engine/render-graph'
import { PERCENT } from '@/lib/numbers'

/** One step of a recipe as the engine draws it: a colour step's numbers (`recipeNumbers`), or a LUT. */
export type DrawnRecipeStep = { blend: StepBlend | undefined } & (
  | { kind: 'colour'; numbers: ReadonlyArray<number> }
  | { kind: 'lut'; lut: DrawnLut }
)

/** A step's result, `after`, mixed over the picture before it, both in floats. */
function mixedPicture(
  before: LevelPicture,
  after: LevelPicture,
  blend: StepBlend,
): LevelPicture {
  const uniforms = [blend.opacity / PERCENT, LAYER_BLENDS.indexOf(blend.mode)]
  return {
    size: before.size,
    drawn: before.drawn,
    region(area) {
      const base = before.region(area)
      const top = after.region(area)
      const pass: PassNode = {
        kind: RenderNodeKind.Pass,
        key: nodeKey(
          base.drawn.key,
          top.drawn.key,
          RenderProgram.RecipeBlend,
          uniforms.join(','),
        ),
        program: RenderProgram.RecipeBlend,
        inputs: [base.drawn.key, top.drawn.key],
        uniforms,
        width: area.width,
        height: area.height,
      }
      return {
        nodes: [...base.nodes, ...top.nodes, pass],
        drawn: { key: pass.key, width: area.width, height: area.height },
      }
    },
  }
}

/** The float picture the last step left, rounded to 8 bits. */
function closedPicture(input: LevelPicture): LevelPicture {
  return {
    size: input.size,
    drawn: input.drawn,
    region(area) {
      const from = input.region(area)
      const pass: PassNode = {
        kind: RenderNodeKind.Pass,
        key: nodeKey(from.drawn.key, RenderProgram.RecipeClose),
        program: RenderProgram.RecipeClose,
        inputs: [from.drawn.key],
        uniforms: [],
        width: area.width,
        height: area.height,
      }
      return {
        nodes: [...from.nodes, pass],
        drawn: { key: pass.key, width: area.width, height: area.height },
      }
    },
  }
}

function drawnStep(input: LevelPicture, step: DrawnRecipeStep): LevelPicture {
  const after =
    step.kind === 'colour'
      ? colourPicture(input, step.numbers, RenderProgram.RecipeColour)
      : lutPicture(input, step.lut, RenderProgram.RecipeLut)
  const { blend } = step
  if (blend === undefined || isDefaultBlend(blend)) return after
  return mixedPicture(input, after, blend)
}

/**
 * A picture with a LUT's recipe drawn on it as `applyRecipe` runs it (LUT
 * lab decision 11): each step in float textures from the one before it, and
 * only the last one's result rounded to 8 bits.
 */
export function recipePicture(
  input: LevelPicture,
  steps: ReadonlyArray<DrawnRecipeStep>,
): LevelPicture {
  if (steps.length === 0) return input
  let picture = sharedPicture(input)
  for (const step of steps) picture = sharedPicture(drawnStep(picture, step))
  return closedPicture(picture)
}
