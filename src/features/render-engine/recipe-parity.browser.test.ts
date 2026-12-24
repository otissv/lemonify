import { afterEach, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'

import { LutInput } from '@/features/luts/lut-lookup'
import { LAYER_BLENDS } from '@/features/pipeline/layer'
import { createSharpStep } from '@/features/pipeline/pipeline'
import type { SharpStep } from '@/features/pipeline/pipeline'
import type { PlanRecipeStep } from '@/features/pipeline/plan/plan-steps'
import type { StepBlend } from '@/features/pipeline/step-blend'
import { compareZoomedOut } from '@/features/render-engine/parity'
import type { Pixels, Renderer } from '@/features/render-engine/renderer'
import {
  enginesUnderTest,
  startRenderer,
} from '@/features/render-engine/testing/browser/engines-under-test'
import { drawRender } from '@/features/render-engine/testing/browser/plan-drawing'
import { pixelsOf } from '@/features/render-engine/testing/browser/sharp-reference'
import { SharpPicture } from '@/features/render-engine/testing/sharp-picture'
import type { SharpRender } from '@/features/render-engine/testing/sharp-picture'
import type { TestLutName } from '@/features/render-engine/testing/test-luts'

let renderers: Renderer[] = []

afterEach(() => {
  for (const renderer of renderers) renderer.destroy()
  renderers = []
})

function sharp(
  op: string,
  options: SharpStep['options'] = {},
  blend?: StepBlend,
): PlanRecipeStep {
  const step = createSharpStep(op, options)
  return blend === undefined ? step : { ...step, blend }
}

function lut(
  name: TestLutName,
  input: LutInput = LutInput.Srgb,
  blend?: StepBlend,
): PlanRecipeStep {
  return { kind: 'lut', lut: name, input, blend }
}

const CASES: ReadonlyArray<{ name: string; steps: PlanRecipeStep[] }> = [
  { name: 'negate', steps: [sharp('negate')] },
  {
    name: 'linear',
    steps: [sharp('linear', { a: [1.2, 0.8, 1], b: [-20, 10, 4] })],
  },
  {
    name: 'recomb',
    steps: [
      sharp('recomb', {
        matrix: [
          [0.4, 0.7, 0.2],
          [0.3, 0.6, 0.1],
          [-0.2, 0.5, 0.9],
        ],
      }),
    ],
  },
  { name: 'threshold', steps: [sharp('threshold', { threshold: 90 })] },
  { name: 'greyscale', steps: [sharp('greyscale')] },
  { name: 'gamma', steps: [sharp('gamma', { gamma: 1.6, gammaOut: 2.4 })] },
  { name: 'tint', steps: [sharp('tint', { colour: '#2f80c0a0' })] },
  {
    name: 'modulate',
    steps: [sharp('modulate', { brightness: 1.2, saturation: 1.6, hue: 70 })],
  },
  { name: 'a 3D LUT', steps: [lut('twisted')] },
  {
    name: 'a 3D LUT on linear light',
    steps: [lut('twisted', LutInput.Linear)],
  },
  { name: 'a LUT with a narrow domain', steps: [lut('narrow')] },
  { name: 'a 1D LUT', steps: [lut('curves')] },
  {
    name: 'steps that leave 0 to 1 and come back',
    steps: [
      sharp('linear', { a: 6, b: -500 }),
      sharp('linear', { a: 1 / 6, b: 500 / 6 }),
    ],
  },
  {
    name: 'colours outside 0 to 1 through every other step',
    steps: [
      sharp('linear', { a: 2, b: -120 }),
      sharp('gamma', { gamma: 1.2, gammaOut: 1 }),
      sharp('modulate', { saturation: 1.4, hue: 30 }),
      lut('twisted', LutInput.Linear, { mode: 'normal', opacity: 30 }),
      sharp('tint', { colour: '#c0802f40' }),
    ],
  },
  ...LAYER_BLENDS.map((mode) => ({
    name: `a step blended by ${mode}`,
    steps: [sharp('linear', { a: 1.5, b: -40 }, { mode, opacity: 70 })],
  })),
]

const RENDERS: ReadonlyArray<{ name: string; render: SharpRender }> =
  CASES.flatMap(({ name, steps }) =>
    [SharpPicture.Scene, SharpPicture.Cutout].map((path) => ({
      name: `${name} on ${path}`,
      render: {
        input: { kind: 'file' as const, path },
        steps: [{ kind: 'recipe' as const, steps }],
      },
    })),
  )

/** Nothing is rounded before the end on either side, so they differ by a rounding at most. */
const MOST_LEVELS_APART = 1

const REGION = 96

function levelsApart(actual: Pixels, expected: Pixels): number {
  let worst = 0
  for (const [index, value] of actual.data.entries())
    worst = Math.max(worst, Math.abs(value - (expected.data[index] ?? 0)))
  return worst
}

describe.each(enginesUnderTest())(
  'recipes as precisely as the server draws them, on $kind',
  (engine) => {
    async function start(): Promise<Renderer> {
      const renderer = await startRenderer(engine)
      renderers.push(renderer)
      return renderer
    }

    it.each(RENDERS)('$name at full size', async ({ render }) => {
      const actual = await drawRender(await start(), render, 0, REGION)
      const expected = pixelsOf(await commands.sharpRender(render))
      expect(actual).toMatchObject({
        width: expected.width,
        height: expected.height,
      })
      expect(levelsApart(actual, expected)).toBeLessThanOrEqual(
        MOST_LEVELS_APART,
      )
    })

    it.each(RENDERS)('$name zoomed out', async ({ render }) => {
      const actual = await drawRender(await start(), render, 1, REGION)
      const expected = pixelsOf(
        await commands.sharpRender({
          ...render,
          preview: { width: actual.width, height: actual.height },
        }),
      )
      const result = compareZoomedOut(actual, expected)
      expect(result, String(result.averageDifference)).toMatchObject({
        sameSize: true,
        passes: true,
      })
    })
  },
)
