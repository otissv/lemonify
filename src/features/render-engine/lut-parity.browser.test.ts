import { afterEach, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'

import { LutInput } from '@/features/luts/lut-lookup'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { PlanEngineStep } from '@/features/pipeline/plan/plan-steps'
import type { StepBlend } from '@/features/pipeline/step-blend'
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
import type { TestLutName } from '@/features/render-engine/testing/test-luts'

let renderers: Renderer[] = []

afterEach(() => {
  for (const renderer of renderers) renderer.destroy()
  renderers = []
})

function lut(
  name: TestLutName,
  input: LutInput = LutInput.Srgb,
  blend?: StepBlend,
): PlanEngineStep {
  return {
    kind: 'lut',
    lut: name,
    input,
    ...(blend === undefined ? {} : { blend }),
  }
}

const CASES: ReadonlyArray<{ name: string; steps: PlanEngineStep[] }> = [
  { name: 'a 3D LUT', steps: [lut('twisted')] },
  {
    name: 'a 3D LUT on linear light',
    steps: [lut('twisted', LutInput.Linear)],
  },
  { name: 'a LUT with a narrow domain', steps: [lut('narrow')] },
  { name: 'a 1D LUT', steps: [lut('curves')] },
  { name: 'a 1D LUT on linear light', steps: [lut('curves', LutInput.Linear)] },
  {
    name: 'a LUT at part strength',
    steps: [lut('twisted', LutInput.Srgb, { mode: 'normal', opacity: 40 })],
  },
  {
    name: 'a LUT blended by colour burn',
    steps: [
      lut('twisted', LutInput.Srgb, { mode: 'colour-burn', opacity: 80 }),
    ],
  },
  {
    name: 'two LUTs on a layer',
    steps: [
      {
        kind: 'layer',
        path: SharpPicture.Overlay,
        ...DEFAULT_LAYER_SETTINGS,
        fit: 'original',
        opacity: 80,
      },
      lut('twisted'),
      lut('curves'),
    ],
  },
]

const RENDERS: ReadonlyArray<{ name: string; render: SharpRender }> =
  CASES.flatMap(({ name, steps }) =>
    [SharpPicture.Scene, SharpPicture.Cutout].map((path) => ({
      name: `${name} on ${path}`,
      render: { input: { kind: 'file' as const, path }, steps },
    })),
  )

const REGION = 96

describe.each(enginesUnderTest())(
  'LUT steps as the server draws them, on $kind',
  (engine) => {
    async function start(): Promise<Renderer> {
      const renderer = await startRenderer(engine)
      renderers.push(renderer)
      return renderer
    }

    it.each(RENDERS)('$name at full size', async ({ render }) => {
      const actual = await drawRender(await start(), render, 0, REGION)
      const expected = pixelsOf(await commands.sharpRender(render))
      const result = compareWithSharp(actual, expected)
      expect(
        result,
        `${result.withinShare} within, ${result.worstDifference} at worst`,
      ).toMatchObject({ sameSize: true, passes: true })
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
      expect(result, `${result.averageDifference} on average`).toMatchObject({
        sameSize: true,
        passes: true,
      })
    })
  },
)
