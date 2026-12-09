import { afterEach, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'

import type { Mask } from '@/features/masks/mask'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type {
  PaintStroke,
  PlanEngineStep,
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

const SPACE = { width: 256, height: 96 }

function masked(
  mask: Mask,
  before: ReadonlyArray<PlanEngineStep> = [],
): SharpRender {
  return {
    input: { kind: 'file', path: SharpPicture.Fade },
    steps: [...before, { kind: 'mask', mask, space: SPACE, images: {} }],
  }
}

const CUTOUT_ID = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a51'
const PAINTING_HEAD = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a52'

function maskStroke(
  index: number,
  colour: string,
  size: number,
  points: Array<[number, number, number]>,
): PaintStroke {
  return {
    digest: `mask-painting-${index}`,
    stroke: {
      tool: 'paint',
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      clip: [
        [0, 0],
        [SPACE.width, 0],
        [SPACE.width, SPACE.height],
        [0, SPACE.height],
      ],
      colour,
      brush: { size, hardness: 70, opacity: 100, flow: 100, spacing: 25 },
      points,
    },
  }
}

const CASES: ReadonlyArray<{ name: string; render: SharpRender }> = [
  {
    name: 'a library image read by its alpha',
    render: {
      input: { kind: 'file', path: SharpPicture.Fade },
      steps: [
        {
          kind: 'mask',
          space: SPACE,
          images: { [CUTOUT_ID]: SharpPicture.Cutout },
          mask: {
            density: 100,
            steps: [
              {
                op: 'image',
                mode: 'add',
                strength: 100,
                image: {
                  sourceId: CUTOUT_ID,
                  channel: 'alpha',
                  fit: 'inside',
                  anchor: 'centre',
                  x: 0,
                  y: 0,
                  scale: 100,
                  rotation: 0,
                },
              },
            ],
          },
        },
      ],
    },
  },
  {
    name: 'a painting',
    render: {
      input: { kind: 'file', path: SharpPicture.Fade },
      steps: [
        {
          kind: 'mask',
          space: SPACE,
          images: {},
          painting: [
            maskStroke(1, '#ffffff', 30, [
              [20, 20, 1],
              [120, 70, 1],
              [230, 30, 0.7],
            ]),
            maskStroke(2, '#000000', 10, [
              [60, 10, 1],
              [60, 90, 1],
            ]),
          ],
          mask: {
            density: 100,
            painting: { head: PAINTING_HEAD, count: 2 },
            steps: [{ op: 'painting' }],
          },
        },
      ],
    },
  },
  {
    name: 'a hard rectangle',
    render: masked({
      density: 100,
      steps: [
        {
          op: 'shape',
          mode: 'add',
          strength: 100,
          shape: { kind: 'rectangle', from: [20, 10], to: [180, 70] },
        },
      ],
    }),
  },
  {
    name: 'a feathered ellipse at 60% density',
    render: masked({
      density: 60,
      steps: [
        {
          op: 'shape',
          mode: 'add',
          strength: 100,
          shape: { kind: 'ellipse', centre: [128, 48], radii: [90, 30] },
        },
        { op: 'feather', radius: 6 },
      ],
    }),
  },
  {
    name: 'gradients, levels and curves',
    render: masked({
      density: 100,
      steps: [
        {
          op: 'gradient',
          mode: 'add',
          strength: 100,
          gradient: { type: 'linear', from: [0, 0], to: [256, 0] },
        },
        {
          op: 'gradient',
          mode: 'subtract',
          strength: 100,
          gradient: { type: 'radial', from: [128, 48], to: [168, 48] },
        },
        {
          op: 'levels',
          inputBlack: 20,
          inputWhite: 230,
          gamma: 1.4,
          outputBlack: 10,
          outputWhite: 245,
        },
        {
          op: 'curves',
          points: [
            [0, 0],
            [100, 160],
            [255, 255],
          ],
        },
        { op: 'blur', radius: 2 },
      ],
    }),
  },
  {
    name: 'an inverted lasso over a placed layer',
    render: {
      input: { kind: 'file', path: SharpPicture.Fade },
      steps: [
        {
          kind: 'layer',
          path: SharpPicture.Overlay,
          ...DEFAULT_LAYER_SETTINGS,
        },
        {
          kind: 'mask',
          space: SPACE,
          images: {},
          mask: {
            density: 100,
            steps: [
              {
                op: 'shape',
                mode: 'add',
                strength: 100,
                shape: {
                  kind: 'lasso',
                  points: [
                    [10, 5],
                    [240, 20],
                    [120, 90],
                  ],
                },
              },
              { op: 'invert' },
              { op: 'grow', by: 2 },
            ],
          },
        },
      ],
    },
  },
]

/** The parity check of decision 26 of the browser preview to-do for mask layers (masks decision 9). */
describe.each(enginesUnderTest())(
  'mask layers as the server draws them, on $kind',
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
