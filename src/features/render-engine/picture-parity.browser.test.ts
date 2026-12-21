import { afterEach, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'

import { canvasSchema } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { LayerSettings } from '@/features/pipeline/layer'
import type {
  PlanBase,
  PlanEngineStep,
  PlanLayer,
  PlanPicture,
} from '@/features/pipeline/plan/plan-steps'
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

function settingsOf(changes: Partial<LayerSettings>): LayerSettings {
  return { ...DEFAULT_LAYER_SETTINGS, ...changes }
}

function layer(
  image: SharpPicture,
  changes: Partial<LayerSettings>,
): PlanLayer {
  return { kind: 'layer', path: image, ...settingsOf(changes) }
}

function picture(
  input: PlanBase,
  steps: ReadonlyArray<PlanEngineStep>,
  changes: Partial<LayerSettings>,
): PlanPicture {
  return { kind: 'embedded-document', input, steps, ...settingsOf(changes) }
}

interface PictureCase {
  name: string
  render: SharpRender
}

const ON_SCENE: PlanBase = { kind: 'file', path: SharpPicture.Scene }

/**
 * An embedded document layer, a document layer and a workflow layer are each
 * a picture of its own (`PlanPicture`): its start through its steps, placed
 * on the picture like a layer.
 */
const PICTURE_CASES: ReadonlyArray<PictureCase> = [
  {
    name: 'an embedded document layer, from a blank canvas of its own',
    render: {
      input: ON_SCENE,
      steps: [
        picture(
          {
            kind: 'canvas',
            canvas: canvasSchema.parse({
              width: 200,
              height: 150,
              background: '#336699',
            }),
          },
          [
            layer(SharpPicture.Overlay, {
              scale: 120,
              rotation: 15,
              opacity: 90,
            }),
          ],
          { opacity: 85, blend: 'screen', rotation: 10, x: -20 },
        ),
      ],
    },
  },
  {
    name: 'a document layer, from an image with a layer of its own',
    render: {
      input: ON_SCENE,
      steps: [
        picture(
          { kind: 'file', path: SharpPicture.Cutout },
          [layer(SharpPicture.Overlay, { blend: 'multiply', x: 40 })],
          { scale: 60, rotation: -30, anchor: 'northeast' },
        ),
      ],
    },
  },
  {
    name: 'a workflow layer, its steps on an image of its own',
    render: {
      input: { kind: 'file', path: SharpPicture.Cutout },
      steps: [
        picture(
          ON_SCENE,
          [
            layer(SharpPicture.Overlay, { fit: 'original' }),
            layer(SharpPicture.Cutout, {
              opacity: 50,
              fit: 'stretch',
              scale: 70,
            }),
          ],
          { fit: 'stretch', scale: 45, blend: 'overlay' },
        ),
      ],
    },
  },
  {
    name: 'a picture of its own inside another',
    render: {
      input: ON_SCENE,
      steps: [
        picture(
          { kind: 'file', path: SharpPicture.Cutout },
          [
            picture(
              { kind: 'file', path: SharpPicture.Overlay },
              [layer(SharpPicture.Scene, { scale: 30, rotation: 45 })],
              { scale: 150, opacity: 70 },
            ),
          ],
          { rotation: 120, scale: 80 },
        ),
      ],
    },
  },
]

const FULL_SIZE_REGION = 96
const ZOOMED_OUT_REGIONS: ReadonlyArray<{ level: number; side: number }> = [
  { level: 1, side: 64 },
  { level: 2, side: 48 },
]

/** The parity check of decision 26 for pictures of their own, against the server's own image engine. */
describe.each(enginesUnderTest())(
  'pictures of their own as the server draws them, on $kind',
  (engine) => {
    async function start(): Promise<Renderer> {
      const renderer = await startRenderer(engine)
      renderers.push(renderer)
      return renderer
    }

    it.each(PICTURE_CASES)(
      '$name at full size, region by region',
      async (test) => {
        const actual = await drawRender(
          await start(),
          test.render,
          0,
          FULL_SIZE_REGION,
        )
        const expected = pixelsOf(await commands.sharpRender(test.render))
        const result = compareWithSharp(actual, expected)
        expect(
          result,
          `${result.withinShare} within, ${result.worstDifference} at worst`,
        ).toMatchObject({ sameSize: true, passes: true })
      },
    )

    it.each(
      PICTURE_CASES.flatMap((test) =>
        ZOOMED_OUT_REGIONS.map((zoom) => ({ ...test, ...zoom })),
      ),
    )('$name at level $level', async (test) => {
      const actual = await drawRender(
        await start(),
        test.render,
        test.level,
        test.side,
      )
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
