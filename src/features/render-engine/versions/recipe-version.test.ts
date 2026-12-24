import { describe, expect, it } from 'vitest'

import { identityLut } from '@/features/luts/lut'
import { LutInput } from '@/features/luts/lut-lookup'
import { createSharpStep } from '@/features/pipeline/pipeline'
import type { BrowserStep } from '@/features/pipeline/plan/browser-plan'
import type {
  PlanEngineStep,
  PlanRecipeStep,
} from '@/features/pipeline/plan/plan-steps'
import type { DrawContext } from '@/features/render-engine/browser-version'
import {
  PROGRAM_LAYOUTS,
  RenderProgram,
} from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderNode } from '@/features/render-engine/render-graph'
import { recordingPicture } from '@/features/render-engine/testing/recording-picture'
import { RECIPE_VERSION } from '@/features/render-engine/versions/recipe-version'

const AREA = { left: 0, top: 0, width: 8, height: 8 }
const SIZE = { width: 64, height: 48 }

const LUT: PlanRecipeStep = { kind: 'lut', lut: '/lut', input: LutInput.Srgb }

function recipe(...steps: PlanRecipeStep[]): PlanEngineStep {
  return { kind: 'recipe', steps }
}

function draw(
  step: PlanEngineStep,
  level = 0,
): { nodes: ReadonlyArray<RenderNode>; levels: number[] } {
  const levels: number[] = []
  const context: DrawContext = {
    level,
    image: () => {
      throw new Error('No image is read.')
    },
    maskImage: () => {
      throw new Error('No mask image is read.')
    },
    lut: () => identityLut(3),
    picture: () => {
      throw new Error('No picture is drawn.')
    },
    before: (at) => {
      levels.push(at)
      return recordingPicture('before', SIZE)
    },
  }
  const browserStep: BrowserStep = {
    stepId: 'recipe',
    step,
    version: RECIPE_VERSION,
  }
  const picture = RECIPE_VERSION.draw(
    browserStep,
    recordingPicture('input', SIZE),
    context,
  )
  return { nodes: picture.region(AREA).nodes, levels }
}

function programs(nodes: ReadonlyArray<RenderNode>): RenderProgram[] {
  const found: RenderProgram[] = []
  for (const node of nodes)
    if (node.kind === RenderNodeKind.Pass) found.push(node.program)
  return found
}

describe('the browser version of a recipe', () => {
  it('draws every step in float colour and rounds once, at the end', () => {
    const drawn = programs(
      draw(
        recipe(
          createSharpStep('negate'),
          { ...LUT, blend: { mode: 'multiply', opacity: 40 } },
          createSharpStep('greyscale'),
        ),
      ).nodes,
    )
    expect(drawn).toEqual([
      RenderProgram.RecipeColour,
      RenderProgram.RecipeLut,
      RenderProgram.RecipeBlend,
      RenderProgram.RecipeColour,
      RenderProgram.RecipeClose,
    ])
    const floats = drawn.map((program) => PROGRAM_LAYOUTS[program].float)
    expect(floats).toEqual([true, true, true, true, undefined])
  })

  it('leaves the picture as it is with no steps', () => {
    expect(draw(recipe()).nodes).toEqual([])
  })

  it('turns down options the browser does not read as Sharp does', () => {
    const { accepts } = RECIPE_VERSION
    expect(accepts?.(recipe(createSharpStep('negate'), LUT))).toBe(true)
    expect(
      accepts?.(recipe(createSharpStep('tint', { colour: 'rgb(1, 2, 3)' }))),
    ).toBe(false)
    expect(accepts?.(LUT)).toBe(false)
    expect(() => draw(LUT)).toThrow(RenderPlanError)
  })

  it('is drawn at the view, but finer for a step that jumps', () => {
    expect(draw(recipe(createSharpStep('negate')), 2).levels).toEqual([])
    expect(draw(recipe(createSharpStep('threshold')), 2).levels).toEqual([0])
    expect(
      draw(recipe({ ...LUT, blend: { mode: 'colour-burn', opacity: 50 } }), 2)
        .levels,
    ).toEqual([0])
  })
})
