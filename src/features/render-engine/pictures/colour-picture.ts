import { nodeKey } from '@/features/render-engine/passes/node-key'
import type { LevelPicture } from '@/features/render-engine/pictures/level-picture'
import {
  COLOUR_UNIFORMS,
  RenderProgram,
} from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { RenderNodeKind } from '@/features/render-engine/render-graph'

type ColourProgram =
  | typeof RenderProgram.Colour
  | typeof RenderProgram.RecipeColour

/** The operation and its numbers, padded with zeros to the uniforms `Colour` takes. */
function colourUniforms(numbers: ReadonlyArray<number>): number[] {
  if (numbers.length > COLOUR_UNIFORMS) {
    throw new RenderPlanError(
      `A colour step takes at most ${COLOUR_UNIFORMS} numbers, not ${numbers.length}.`,
    )
  }
  const uniforms = [...numbers]
  while (uniforms.length < COLOUR_UNIFORMS) uniforms.push(0)
  return uniforms
}

/**
 * A picture with a Sharp colour step drawn on it pixel by pixel
 * (`RenderProgram.Colour`): each region from the same region of the
 * picture, at whatever level the picture is drawn at, since each pixel
 * depends on that pixel alone. `numbers` are the `ColourOperation` and
 * what it takes; `program` draws it in 8 bits, or in floats for a recipe.
 */
export function colourPicture(
  input: LevelPicture,
  numbers: ReadonlyArray<number>,
  program: ColourProgram = RenderProgram.Colour,
): LevelPicture {
  const uniforms = colourUniforms(numbers)
  const named = uniforms.join(',')
  return {
    size: input.size,
    drawn: input.drawn,
    region(area) {
      const from = input.region(area)
      const key = nodeKey(from.drawn.key, program, named)
      return {
        nodes: [
          ...from.nodes,
          {
            kind: RenderNodeKind.Pass,
            key,
            program,
            inputs: [from.drawn.key],
            uniforms,
            width: area.width,
            height: area.height,
          },
        ],
        drawn: { key, width: area.width, height: area.height },
      }
    },
  }
}
