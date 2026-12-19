import { afterEach, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'

import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  createColourLayerStep,
  createGradientLayerStep,
} from '@/features/pipeline/fill-layer-kinds'
import type { FillLayerStep } from '@/features/pipeline/fill-layer-kinds'
import { planPipeline } from '@/features/pipeline/plan/plan-pipeline'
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

/** The size of the Scene picture the layers are drawn over. */
const CANVAS = canvasOfSize(320, 240)
const FULL_SIZE_REGION = 96
const ZOOMED_OUT = [
  { level: 1, side: 64 },
  { level: 2, side: 48 },
]

interface FillCase {
  name: string
  step: FillLayerStep
}

const CASES: ReadonlyArray<FillCase> = [
  {
    name: 'a linear gradient layer of three stops',
    step: createGradientLayerStep({
      from: [10, 20],
      to: [90, 70],
      stops: [
        { colour: '#e74c3c', at: 0 },
        { colour: '#f1c40f', at: 40 },
        { colour: '#3498db', at: 100 },
      ],
    }),
  },
  {
    name: 'a radial gradient layer, multiplied at 70%, moved and turned',
    step: {
      ...createGradientLayerStep({
        type: 'radial',
        from: [50, 50],
        to: [80, 50],
        stops: [
          { colour: '#ffffff', at: 0 },
          { colour: '#2ecc71', at: 100 },
        ],
      }),
      opacity: 70,
      blend: 'multiply',
      x: 30,
      y: -12,
      rotation: 20,
    },
  },
  {
    name: 'a colour layer at half opacity, screened',
    step: {
      ...createColourLayerStep({ colour: '#3366cc' }),
      opacity: 50,
      blend: 'screen',
    },
  },
]

/** The render the server makes of the Scene with the fill layer over it, planned as the app plans it. */
async function renderOf(test: FillCase): Promise<SharpRender> {
  const plan = await planPipeline(CANVAS, [test.step], {
    aiResultPath: async () => undefined,
    source: async () => undefined,
    used: async () => undefined,
    painting: async () => undefined,
    depth: async () => undefined,
    lut: async () => undefined,
  })
  return {
    input: { kind: 'file', path: SharpPicture.Scene },
    steps: plan.steps,
  }
}

/**
 * The parity check of decision 26 for fill layers (fill layers to-do): a
 * gradient or colour layer drawn by each engine region by region, against
 * the server's own image engine.
 */
describe.each(enginesUnderTest())(
  'fill layers as the server draws them, on $kind',
  (engine) => {
    async function start(): Promise<Renderer> {
      const renderer = await startRenderer(engine)
      renderers.push(renderer)
      return renderer
    }

    it.each(CASES)('$name at full size, region by region', async (test) => {
      const render = await renderOf(test)
      const actual = await drawRender(
        await start(),
        render,
        0,
        FULL_SIZE_REGION,
      )
      const expected = pixelsOf(await commands.sharpRender(render))
      const result = compareWithSharp(actual, expected)
      expect(
        result,
        `${result.withinShare} within, ${result.worstDifference} at worst`,
      ).toMatchObject({ sameSize: true, passes: true })
    })

    it.each(
      CASES.flatMap((test) => ZOOMED_OUT.map((zoom) => ({ ...test, ...zoom }))),
    )('$name at level $level', async (test) => {
      const render = await renderOf(test)
      const actual = await drawRender(
        await start(),
        render,
        test.level,
        test.side,
      )
      const expected = pixelsOf(
        await commands.sharpRender({
          ...render,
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
