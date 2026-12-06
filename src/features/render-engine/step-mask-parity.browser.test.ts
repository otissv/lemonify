import { afterEach, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'

import type { Mask } from '@/features/masks/mask'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { LayerSettings } from '@/features/pipeline/layer'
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

const CANVAS = { width: 256, height: 96 }

const ELLIPSE: Mask = {
  density: 80,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'ellipse', centre: [128, 48], radii: [90, 30] },
    },
    { op: 'feather', radius: 4 },
  ],
}

function masked(
  mask: Mask,
  steps: ReadonlyArray<PlanEngineStep>,
  placement?: LayerSettings,
): PlanEngineStep {
  return {
    kind: 'masked',
    mask: {
      mask,
      canvas: CANVAS,
      images: {},
      ...(placement === undefined ? {} : { placement }),
    },
    steps,
    stepIds: steps.map((_, index) => `step-${index}`),
  }
}

function render(step: PlanEngineStep): SharpRender {
  return { input: { kind: 'file', path: SharpPicture.Fade }, steps: [step] }
}

const PLACED = { ...DEFAULT_LAYER_SETTINGS, scale: 60, x: 30, rotation: 20 }

const CASES: ReadonlyArray<{ name: string; render: SharpRender }> = [
  {
    name: "a group's steps through the group's mask",
    render: render(
      masked(ELLIPSE, [
        {
          kind: 'sharp',
          id: 'negate',
          op: 'negate',
          options: {},
          enabled: true,
        },
        { kind: 'layer', path: SharpPicture.Overlay, ...PLACED },
      ]),
    ),
  },
  {
    name: 'a negate through a feathered ellipse',
    render: render(
      masked(ELLIPSE, [
        {
          kind: 'sharp',
          id: 'negate',
          op: 'negate',
          options: {},
          enabled: true,
        },
      ]),
    ),
  },
  {
    name: 'a layer through a mask pinned to the canvas',
    render: render(
      masked(ELLIPSE, [
        { kind: 'layer', path: SharpPicture.Overlay, ...PLACED },
      ]),
    ),
  },
  {
    name: 'a layer through a mask that moves, scales and turns with it',
    render: render(
      masked(
        ELLIPSE,
        [{ kind: 'layer', path: SharpPicture.Overlay, ...PLACED }],
        PLACED,
      ),
    ),
  },
]

/** The parity check of decision 26 of the browser preview to-do for a step's own mask (masks decisions 3, 5, 7 and 9). */
describe.each(enginesUnderTest())(
  'steps drawn through their own mask as the server draws them, on $kind',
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
