import { afterEach, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'

import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { createSharpStep } from '@/features/pipeline/pipeline'
import type { SharpStep } from '@/features/pipeline/pipeline'
import type { PlanBase, PlanLayer } from '@/features/pipeline/plan/plan-steps'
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

let renderers: Renderer[] = []

afterEach(() => {
  for (const renderer of renderers) renderer.destroy()
  renderers = []
})

function step(
  op: string,
  options: SharpStep['options'] = {},
  blend?: StepBlend,
): SharpStep {
  const made = createSharpStep(op, options)
  return blend === undefined ? made : { ...made, blend }
}

interface StepCase {
  name: string
  steps: ReadonlyArray<SharpStep>
}

/** Every colour operation the browser draws, with options that reach each part of it. */
const COLOUR_CASES: ReadonlyArray<StepCase> = [
  { name: 'negate', steps: [step('negate')] },
  { name: 'linear', steps: [step('linear', { a: 1.4, b: -30 })] },
  {
    name: 'linear per channel',
    steps: [step('linear', { a: [0.6, 1.2, 1.9], b: [40, -12.5, 3] })],
  },
  {
    name: 'recomb',
    steps: [
      step('recomb', {
        matrix: [
          [0.3588, 0.7044, 0.1368],
          [0.299, 0.587, 0.114],
          [0.2392, 0.4696, 0.0912],
        ],
      }),
    ],
  },
  { name: 'threshold', steps: [step('threshold', { threshold: 100 })] },
  {
    name: 'threshold on grey',
    steps: [step('threshold', { threshold: 140, greyscale: true })],
  },
  { name: 'greyscale', steps: [step('greyscale')] },
  { name: 'gamma', steps: [step('gamma')] },
  {
    name: 'gamma with gamma out',
    steps: [step('gamma', { gamma: 1.4, gammaOut: 2.6 })],
  },
  { name: 'tint', steps: [step('tint', { colour: '#2f80c0' })] },
  {
    name: 'a see-through tint by name',
    steps: [step('tint', { colour: { r: 255, g: 99, b: 71, alpha: 0.45 } })],
  },
  {
    name: 'modulate',
    steps: [
      step('modulate', {
        brightness: 1.3,
        saturation: 0.6,
        hue: 75,
        lightness: -8,
      }),
    ],
  },
  { name: 'opacity', steps: [step('opacity', { percent: 37 })] },
  {
    name: 'blended',
    steps: [step('negate', {}, { mode: 'overlay', opacity: 65 })],
  },
  {
    name: 'blended normal at full opacity',
    steps: [step('tint', { colour: 'teal' }, { mode: 'normal', opacity: 100 })],
  },
  ...(['colour-burn', 'colour-dodge'] as const).flatMap((mode) => [
    {
      name: `blended by ${mode} where a channel is empty or full`,
      steps: [step('negate', {}, { mode, opacity: 70 })],
    },
    {
      name: `blended by ${mode} at full opacity where a channel is empty or full`,
      steps: [step('negate', {}, { mode, opacity: 100 })],
    },
    {
      name: `a tint blended by ${mode}`,
      steps: [step('tint', { colour: '#ff8800' }, { mode, opacity: 80 })],
    },
  ]),
  {
    name: 'blended by every channel',
    steps: [
      step('modulate', { hue: 180 }, { mode: 'difference', opacity: 80 }),
    ],
  },
  {
    name: 'several, in the order listed (decision 30)',
    steps: [
      step('negate'),
      step('tint', { colour: '#ff0000' }),
      step('threshold', { threshold: 60 }),
    ],
  },
]

/** Every geometry operation the browser draws, with options that reach each part of it, on 320 × 240 pictures. */
const GEOMETRY_CASES: ReadonlyArray<StepCase> = [
  { name: 'flip', steps: [step('flip')] },
  { name: 'flop', steps: [step('flop')] },
  { name: 'rotate a quarter', steps: [step('rotate', { angle: 90 })] },
  { name: 'rotate back a quarter', steps: [step('rotate', { angle: -90 })] },
  { name: 'rotate a half', steps: [step('rotate', { angle: 180 })] },
  { name: 'rotate on black', steps: [step('rotate', { angle: 30 })] },
  {
    name: 'rotate on a see-through colour',
    steps: [step('rotate', { angle: -17.5, background: '#33669980' })],
  },
  {
    name: 'extract',
    steps: [step('extract', { left: 37, top: 21, width: 151, height: 97 })],
  },
  {
    name: 'extend on black',
    steps: [step('extend', { left: 13, top: 7, right: 30, bottom: 2 })],
  },
  {
    name: 'extend on a colour',
    steps: [
      step('extend', {
        left: 9,
        bottom: 17,
        background: { r: 200, g: 40, b: 90, alpha: 0.4 },
      }),
    ],
  },
  {
    name: 'extend by copying',
    steps: [step('extend', { left: 25, top: 11, extendWith: 'copy' })],
  },
  {
    name: 'extend by repeating',
    steps: [step('extend', { right: 70, bottom: 33, extendWith: 'repeat' })],
  },
  {
    name: 'extend by mirroring',
    steps: [
      step('extend', { left: 41, top: 19, right: 5, extendWith: 'mirror' }),
    ],
  },
  { name: 'resize smaller', steps: [step('resize', { width: 201 })] },
  { name: 'resize larger', steps: [step('resize', { height: 377 })] },
  {
    name: 'resize to fill',
    steps: [step('resize', { width: 150, height: 210, fit: 'fill' })],
  },
  {
    name: 'resize to cover',
    steps: [step('resize', { width: 170, height: 90, position: 'southeast' })],
  },
  {
    name: 'resize to contain',
    steps: [
      step('resize', {
        width: 170,
        height: 170,
        fit: 'contain',
        background: '#ffcc0080',
      }),
    ],
  },
  {
    name: 'resize inside',
    steps: [step('resize', { width: 99, height: 99, fit: 'inside' })],
  },
  {
    name: 'resize to contain against the left edge',
    steps: [
      step('resize', {
        width: 400,
        height: 100,
        fit: 'contain',
        position: 'west',
        background: '#ffcc00',
      }),
    ],
  },
  {
    name: 'resize to contain without reduction',
    steps: [
      step('resize', {
        width: 100,
        height: 500,
        fit: 'contain',
        withoutReduction: true,
      }),
    ],
  },
  {
    name: 'scale',
    steps: [step('scale', { percent: 45, verticalPercent: 70 })],
  },
  {
    name: 'a geometry step then a colour step',
    steps: [
      step('rotate', { angle: 12 }),
      step('negate'),
      step('extract', { left: 20, top: 30, width: 200, height: 150 }),
    ],
  },
]

/** Every filter the browser draws, with options that reach each part of it. */
const FILTER_CASES: ReadonlyArray<StepCase> = [
  { name: 'mild blur', steps: [step('blur')] },
  { name: 'Gaussian blur', steps: [step('blur', { sigma: 2.5 })] },
  {
    name: 'Gaussian blur reaching further',
    steps: [step('blur', { sigma: 1.2, minAmplitude: 0.05 })],
  },
  { name: 'wide Gaussian blur', steps: [step('blur', { sigma: 23 })] },
  {
    name: 'Gaussian blur at float precision',
    steps: [step('blur', { sigma: 1.5, precision: 'float' })],
  },
  { name: 'mild sharpen', steps: [step('sharpen')] },
  { name: 'sharpen with a sigma', steps: [step('sharpen', { sigma: 1.5 })] },
  ...[0.000001, 0.7, 1.5, 3, 10].map((sigma) => ({
    name: `sharpen with m1 and m2 at the most the browser draws, at sigma ${sigma} (decision 34)`,
    steps: [step('sharpen', { sigma, m1: 2, m2: 2, x1: 0, y2: 100, y3: 100 })],
  })),
  {
    name: 'sharpen with every option',
    steps: [
      step('sharpen', { sigma: 0.7, m1: 2, m2: 0.5, x1: 5, y2: 2, y3: 40 }),
    ],
  },
  {
    name: 'convolve',
    steps: [
      step('convolve', {
        width: 3,
        height: 3,
        kernel: [-2, -1, 0, -1, 1, 1, 0, 1, 2],
      }),
    ],
  },
  {
    name: 'convolve with a fractional kernel',
    steps: [
      step('convolve', {
        width: 3,
        height: 3,
        kernel: [0, 0.1, 0, 0.3, 0.4, 0.2, 0, 0, 0],
      }),
    ],
  },
  {
    name: 'convolve with an even kernel and a scale',
    steps: [
      step('convolve', {
        width: 4,
        height: 3,
        kernel: [1, 0, 2, 5, 1, 3, 5, 3, 0, 1, 2, 1],
        scale: 24,
      }),
    ],
  },
  {
    name: 'blended blur',
    steps: [step('blur', { sigma: 4 }, { mode: 'multiply', opacity: 70 })],
  },
]

/** An opaque picture and a see-through one, since Sharp keeps alpha apart only when there is some. */
const STARTS: ReadonlyArray<{ start: string; input: PlanBase }> = [
  {
    start: 'an opaque picture',
    input: { kind: 'file', path: SharpPicture.Scene },
  },
  {
    start: 'a see-through picture',
    input: { kind: 'file', path: SharpPicture.Cutout },
  },
]

const AFTER_A_LAYER: PlanLayer = {
  kind: 'layer',
  path: SharpPicture.Overlay,
  ...DEFAULT_LAYER_SETTINGS,
  fit: 'original',
  opacity: 80,
}

interface RenderCase {
  name: string
  render: SharpRender
}

const RENDER_CASES: ReadonlyArray<RenderCase> = [
  ...[...COLOUR_CASES, ...GEOMETRY_CASES, ...FILTER_CASES].flatMap((test) =>
    STARTS.map(({ start, input }) => ({
      name: `${test.name} on ${start}`,
      render: { input, steps: test.steps },
    })),
  ),
  {
    name: 'the stand-in of an AI tool that makes the picture larger',
    render: {
      input: { kind: 'file', path: SharpPicture.Cutout },
      steps: [{ kind: 'scale', factor: 2 }, step('flop')],
    },
  },
  {
    name: 'a colour step on a layer',
    render: {
      input: { kind: 'file', path: SharpPicture.Scene },
      steps: [AFTER_A_LAYER, step('modulate', { saturation: 1.8, hue: -40 })],
    },
  },
]

/**
 * Steps libvips works out in whole levels, which the browser draws exactly,
 * on saturated colours at every alpha, where unpremultiplying is least
 * forgiving.
 */
const EXACT_CASES: ReadonlyArray<StepCase> = [
  {
    name: 'resize past a box shrink by three both ways',
    steps: [step('resize', { width: 36, height: 13, fit: 'fill' })],
  },
  {
    name: 'resize past a box shrink that does not divide',
    steps: [step('resize', { width: 20, height: 8, fit: 'fill' })],
  },
  { name: 'resize smaller', steps: [step('resize', { width: 101 })] },
  { name: 'resize larger', steps: [step('resize', { width: 397 })] },
  { name: 'Gaussian blur', steps: [step('blur', { sigma: 2.5 })] },
  { name: 'mild blur', steps: [step('blur')] },
  {
    name: 'convolve',
    steps: [
      step('convolve', {
        width: 3,
        height: 3,
        kernel: [1, 2, 1, 2, 4, 2, 1, 2, 1],
      }),
    ],
  },
]

/** The strongest sharpen the browser draws (decision 34), at every sigma, on colours at every alpha, where a stronger one leaves Sharp's rule. */
const SHARPEST_CASES: ReadonlyArray<StepCase> = [0.000001, 0.7, 1.5, 3, 10].map(
  (sigma) => ({
    name: `sharpen with m1 and m2 of 2 at sigma ${sigma}`,
    steps: [step('sharpen', { sigma, m1: 2, m2: 2, x1: 0, y2: 100, y3: 100 })],
  }),
)

const FULL_SIZE_REGION = 96
const ZOOMED_OUT_REGIONS: ReadonlyArray<{ level: number; side: number }> = [
  { level: 1, side: 64 },
  { level: 2, side: 48 },
]

/**
 * The parity check of decision 26 for Sharp steps (section 6 of the browser
 * preview to-do): each step the browser draws, against the server's own
 * image engine, which applies each step on its own in the order listed
 * (decision 30).
 */
describe.each(enginesUnderTest())(
  'Sharp steps as the server draws them, on $kind',
  (engine) => {
    async function start(): Promise<Renderer> {
      const renderer = await startRenderer(engine)
      renderers.push(renderer)
      return renderer
    }

    it.each(RENDER_CASES)(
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

    it.each(EXACT_CASES)(
      '$name on colours at every alpha, exactly',
      async (test) => {
        const render = {
          input: { kind: 'file' as const, path: SharpPicture.Fade },
          steps: test.steps,
        }
        const actual = await drawRender(
          await start(),
          render,
          0,
          FULL_SIZE_REGION,
        )
        const expected = pixelsOf(await commands.sharpRender(render))
        const result = compareWithSharp(actual, expected)
        expect(result, `${result.worstDifference} at worst`).toMatchObject({
          sameSize: true,
          worstDifference: 0,
        })
      },
    )

    it.each(SHARPEST_CASES)(
      '$name on colours at every alpha, at full size',
      async (test) => {
        const render = {
          input: { kind: 'file' as const, path: SharpPicture.Fade },
          steps: test.steps,
        }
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
      },
    )

    it.each(
      RENDER_CASES.flatMap((test) =>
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
