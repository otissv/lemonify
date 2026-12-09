import { afterEach, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'

import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { PlanEngineStep } from '@/features/pipeline/plan/plan-steps'
import {
  compareWithSharp,
  compareZoomedOut,
} from '@/features/render-engine/parity'
import type { Renderer } from '@/features/render-engine/renderer'
import {
  enginesUnderTest,
  startRenderer,
} from '@/features/render-engine/testing/browser/engines-under-test'
import { drawRender } from '@/features/render-engine/testing/browser/plan-drawing'
import { pixelsOf } from '@/features/render-engine/testing/browser/sharp-reference'
import { SharpPicture } from '@/features/render-engine/testing/sharp-picture'
import type { SharpRender } from '@/features/render-engine/testing/sharp-picture'

let renderers: Renderer[] = []

afterEach(() => {
  for (const renderer of renderers) renderer.destroy()
  renderers = []
})

const PLACED = { ...DEFAULT_LAYER_SETTINGS, scale: 60, x: 30, rotation: 20 }
const OVERLAY: PlanEngineStep = {
  kind: 'layer',
  path: SharpPicture.Overlay,
  ...PLACED,
}
const NEGATE: PlanEngineStep = {
  kind: 'sharp',
  id: 'negate',
  op: 'negate',
  options: {},
  enabled: true,
}
const BLUR: PlanEngineStep = {
  kind: 'sharp',
  id: 'blur',
  op: 'blur',
  options: { sigma: 3 },
  enabled: true,
}

function clipped(
  base: ReadonlyArray<PlanEngineStep>,
  steps: ReadonlyArray<PlanEngineStep>,
): PlanEngineStep {
  return {
    kind: 'clipped',
    base,
    baseStepIds: base.map((_, index) => `base-${index}`),
    steps,
    stepIds: steps.map((_, index) => `step-${index}`),
  }
}

function render(step: PlanEngineStep): SharpRender {
  return { input: { kind: 'file', path: SharpPicture.Fade }, steps: [step] }
}

const RESIZE: PlanEngineStep = {
  kind: 'sharp',
  id: 'resize',
  op: 'resize',
  options: { width: 200, height: 120, fit: 'fill' },
  enabled: true,
}

const CASES: ReadonlyArray<{ name: string; render: SharpRender }> = [
  {
    name: 'a resize clipped to a placed layer, the pictures before it stretched to match',
    render: render(clipped([OVERLAY], [RESIZE, NEGATE])),
  },
  {
    name: 'a negate clipped to a placed layer',
    render: render(clipped([OVERLAY], [NEGATE])),
  },
  {
    name: 'a layer and a blur clipped to a placed layer',
    render: render(
      clipped(
        [OVERLAY],
        [
          { kind: 'layer', path: SharpPicture.Fade, ...DEFAULT_LAYER_SETTINGS },
          BLUR,
        ],
      ),
    ),
  },
  {
    name: 'a negate clipped to a group of a layer and a blur',
    render: render(clipped([OVERLAY, BLUR], [NEGATE])),
  },
]

/** The parity check of decision 26 of the browser preview to-do for clipping masks (masks decision 14). */
describe.each(enginesUnderTest())(
  'steps clipped to a base as the server draws them, on $kind',
  (engine) => {
    async function start(): Promise<Renderer> {
      const renderer = await startRenderer(engine)
      renderers.push(renderer)
      return renderer
    }

    it.each(CASES)('$name at full size, region by region', async (test) => {
      const actual = await drawRender(await start(), test.render, 0, 96)
      const expected = pixelsOf(await commands.sharpRender(test.render))
      const result = compareWithSharp(actual, expected)
      expect(
        result,
        `${result.withinShare} within, ${result.worstDifference} at worst`,
      ).toMatchObject({ sameSize: true, passes: true })
    })

    it.each(CASES)('$name at level 1', async (test) => {
      const actual = await drawRender(await start(), test.render, 1, 64)
      const expected = pixelsOf(
        await commands.sharpRender({
          ...test.render,
          preview: { width: actual.width, height: actual.height },
        }),
      )
      const result = compareZoomedOut(actual, expected)
      expect(result, `${result.averageDifference} on average`).toMatchObject({
        sameSize: true,
        passes: true,
      })
    })
  },
)
