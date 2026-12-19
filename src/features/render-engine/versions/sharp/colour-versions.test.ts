import { describe, expect, it } from 'vitest'

import { createSharpStep } from '@/features/pipeline/pipeline'
import type { SharpStep } from '@/features/pipeline/pipeline'
import type { BrowserStep } from '@/features/pipeline/plan/browser-plan'
import type { StepBlend } from '@/features/pipeline/step-blend'
import type {
  BrowserVersion,
  DrawContext,
} from '@/features/render-engine/browser-version'
import { blendedPicture } from '@/features/render-engine/pictures/blended-picture'
import { colourPicture } from '@/features/render-engine/pictures/colour-picture'
import { wholeArea } from '@/features/render-engine/pictures/level-picture'
import { resizedPicture } from '@/features/render-engine/pictures/resized-picture'
import type { LevelPicture } from '@/features/render-engine/pictures/level-picture'
import { ColourOperation } from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { recordingPicture } from '@/features/render-engine/testing/recording-picture'
import { SHARP_COLOUR_VERSIONS } from '@/features/render-engine/versions/sharp/colour-versions'
import { tintOf } from '@/features/render-engine/versions/sharp/sharp-colour'

const INPUT = recordingPicture(
  'input',
  { width: 50, height: 40 },
  { width: 200, height: 160 },
)

const FULL_SIZE = recordingPicture('full size', { width: 200, height: 160 })

const CONTEXT: DrawContext = {
  level: 2,
  image() {
    throw new Error('A colour step reads no image.')
  },
  picture() {
    throw new Error('A colour step draws no picture of its own.')
  },
  lut: () => {
    throw new Error('No LUT is read.')
  },
  maskImage(): never {
    throw new Error('This step reads no mask image.')
  },
  before(level) {
    if (level !== 0)
      throw new Error(
        'A step is drawn at full size or at the level of the picture.',
      )
    return FULL_SIZE
  },
}

function atFullSize(): DrawContext {
  return { ...CONTEXT, level: 0 }
}

function sharpStep(
  op: string,
  options: SharpStep['options'],
  blend?: StepBlend,
): SharpStep {
  const step = createSharpStep(op, options)
  return blend === undefined ? step : { ...step, blend }
}

function versionOf(op: string): BrowserVersion {
  const version =
    SHARP_COLOUR_VERSIONS[op as keyof typeof SHARP_COLOUR_VERSIONS]
  if (version === undefined) throw new Error(`No browser version of ${op}.`)
  return version
}

function draw(step: SharpStep): LevelPicture {
  const version = versionOf(step.op)
  const browserStep: BrowserStep = { stepId: step.id, step, version }
  return version.draw(browserStep, INPUT, CONTEXT)
}

function nodesOf(picture: LevelPicture): unknown {
  return picture.region(wholeArea(picture.drawn))
}

interface Drawn {
  name: string
  op: string
  options: SharpStep['options']
  numbers: ReadonlyArray<number>
}

const RED_TINT = tintOf({ r: 255, g: 0, b: 0, alpha: 255 })
const SOFT_TEAL_TINT = tintOf({ r: 0, g: 128, b: 128, alpha: 85 })

const DRAWN: ReadonlyArray<Drawn> = [
  {
    name: 'negate',
    op: 'negate',
    options: {},
    numbers: [ColourOperation.Negate],
  },
  {
    name: 'negate keeping alpha',
    op: 'negate',
    options: { alpha: false },
    numbers: [ColourOperation.Negate],
  },
  {
    name: 'linear with one number each',
    op: 'linear',
    options: { a: 1.5, b: -20 },
    numbers: [ColourOperation.Linear, 1.5, 1.5, 1.5, -20, -20, -20],
  },
  {
    name: 'linear with a alone',
    op: 'linear',
    options: { a: 0.5 },
    numbers: [ColourOperation.Linear, 0.5, 0.5, 0.5, 0, 0, 0],
  },
  {
    name: 'linear with b alone',
    op: 'linear',
    options: { b: 12 },
    numbers: [ColourOperation.Linear, 1, 1, 1, 12, 12, 12],
  },
  {
    name: 'linear per channel',
    op: 'linear',
    options: { a: [1, 0.5, 2], b: [0, 10, -5] },
    numbers: [ColourOperation.Linear, 1, 0.5, 2, 0, 10, -5],
  },
  {
    name: 'recomb 3 by 3',
    op: 'recomb',
    options: {
      matrix: [
        [0.3588, 0.7044, 0.1368],
        [0.299, 0.587, 0.114],
        [0.2392, 0.4696, 0.0912],
      ],
    },
    numbers: [
      ColourOperation.Recomb,
      0.3588,
      0.7044,
      0.1368,
      0.299,
      0.587,
      0.114,
      0.2392,
      0.4696,
      0.0912,
    ],
  },
  {
    name: 'greyscale',
    op: 'greyscale',
    options: {},
    numbers: [ColourOperation.Greyscale],
  },
  {
    name: 'grayscale',
    op: 'grayscale',
    options: { enabled: true },
    numbers: [ColourOperation.Greyscale],
  },
  {
    name: 'gamma by default',
    op: 'gamma',
    options: {},
    numbers: [ColourOperation.Gamma, 2.2, 2.2],
  },
  {
    name: 'gamma with gamma out',
    op: 'gamma',
    options: { gamma: 1.5, gammaOut: 2.5 },
    numbers: [ColourOperation.Gamma, 1.5, 2.5],
  },
  {
    name: 'tint',
    op: 'tint',
    options: { colour: '#ff0000' },
    numbers: [ColourOperation.Tint, RED_TINT.a, RED_TINT.b, RED_TINT.strength],
  },
  {
    name: 'a soft tint by name',
    op: 'tint',
    options: { colour: { r: 0, g: 128, b: 128, alpha: 0.333 } },
    numbers: [
      ColourOperation.Tint,
      SOFT_TEAL_TINT.a,
      SOFT_TEAL_TINT.b,
      SOFT_TEAL_TINT.strength,
    ],
  },
  {
    name: 'modulate',
    op: 'modulate',
    options: { brightness: 1.2, saturation: 0.5, hue: 400, lightness: -10 },
    numbers: [ColourOperation.Modulate, 1.2, 0.5, 40, -10],
  },
  {
    name: 'modulate turning back',
    op: 'modulate',
    options: { hue: -90 },
    numbers: [ColourOperation.Modulate, 1, 1, -90, 0],
  },
  {
    name: 'opacity',
    op: 'opacity',
    options: { percent: 35 },
    numbers: [ColourOperation.Opacity, 0.35],
  },
]

const UNCHANGED: ReadonlyArray<Omit<Drawn, 'numbers'>> = [
  {
    name: 'greyscale turned off',
    op: 'greyscale',
    options: { enabled: false },
  },
  { name: 'threshold at 0', op: 'threshold', options: { threshold: 0 } },
  { name: 'modulate by nothing', op: 'modulate', options: {} },
  { name: 'modulate by a whole turn', op: 'modulate', options: { hue: 720 } },
  { name: 'linear with nothing', op: 'linear', options: {} },
  { name: 'linear with a null', op: 'linear', options: { a: null } },
]

const TURNED_DOWN: ReadonlyArray<Omit<Drawn, 'numbers'>> = [
  {
    name: 'negate of alpha, which depends on whether the whole picture is opaque',
    op: 'negate',
    options: { alpha: true },
  },
  {
    name: 'linear with a value for alpha',
    op: 'linear',
    options: { a: [1, 1, 1, 0.5], b: [0, 0, 0, 0] },
  },
  {
    name: 'linear with two values',
    op: 'linear',
    options: { a: [1, 2], b: [0, 0] },
  },
  {
    name: 'linear with a and b of different lengths',
    op: 'linear',
    options: { a: 2, b: [1, 2, 3] },
  },
  {
    name: 'linear with a list and no b',
    op: 'linear',
    options: { a: [1, 2, 3] },
  },
  {
    name: 'recomb 4 by 4',
    op: 'recomb',
    options: {
      matrix: [
        [1, 0, 0, 0],
        [0, 1, 0, 0],
        [0, 0, 1, 0],
        [0, 0, 0, 1],
      ],
    },
  },
  { name: 'tint in rgb()', op: 'tint', options: { colour: 'rgb(10, 20, 30)' } },
  {
    name: 'modulate by part of a degree',
    op: 'modulate',
    options: { hue: 12.5 },
  },
  { name: 'options Sharp refuses', op: 'gamma', options: { gamma: 5 } },
]

describe('Sharp colour steps in the browser (section 6 of the browser preview to-do)', () => {
  it.each(DRAWN)(
    'draws $name with the colour program, at the level the picture is drawn at',
    ({ op, options, numbers }) => {
      const step = sharpStep(op, options)
      expect(versionOf(op).accepts?.(step)).toBe(true)
      expect(nodesOf(draw(step))).toEqual(
        nodesOf(colourPicture(INPUT, numbers)),
      )
    },
  )

  it.each<{ options: SharpStep['options']; numbers: ReadonlyArray<number> }>([
    { options: {}, numbers: [ColourOperation.Threshold, 128, 0] },
    {
      options: { threshold: 90, greyscale: true },
      numbers: [ColourOperation.Threshold, 90, 1],
    },
  ])(
    'draws threshold $options at full size and shrinks it, since a smaller picture loses which pixels pass (decision 26)',
    ({ options, numbers }) => {
      const step = sharpStep('threshold', options)
      expect(versionOf('threshold').accepts?.(step)).toBe(true)
      const expected = resizedPicture(
        colourPicture(FULL_SIZE, numbers),
        INPUT.drawn,
      )
      expect(nodesOf(draw(step))).toEqual(nodesOf(expected))
    },
  )

  it('draws threshold on the picture itself at full size, blended there before it is shrunk', () => {
    const version = versionOf('threshold')
    const blend = { mode: 'overlay', opacity: 30 } as const
    const step = sharpStep('threshold', { threshold: 70 }, blend)
    const numbers = [ColourOperation.Threshold, 70, 0]
    const full = version.draw(
      { stepId: step.id, step, version },
      FULL_SIZE,
      atFullSize(),
    )
    expect(nodesOf(full)).toEqual(
      nodesOf(
        blendedPicture(FULL_SIZE, colourPicture(FULL_SIZE, numbers), blend),
      ),
    )
    const shrunk = draw(step)
    expect(nodesOf(shrunk)).toEqual(nodesOf(resizedPicture(full, INPUT.drawn)))
  })

  it.each(['colour-dodge', 'colour-burn'] as const)(
    'draws a step blended by %s at full size and shrinks it, since the blend jumps where a channel is empty or full (decision 26)',
    (mode) => {
      const blend = { mode, opacity: 70 }
      const negate = [ColourOperation.Negate]
      expect(nodesOf(draw(sharpStep('negate', {}, blend)))).toEqual(
        nodesOf(
          resizedPicture(
            blendedPicture(FULL_SIZE, colourPicture(FULL_SIZE, negate), blend),
            INPUT.drawn,
          ),
        ),
      )
      const unchanged = sharpStep('greyscale', { enabled: false }, blend)
      expect(nodesOf(draw(unchanged))).toEqual(
        nodesOf(
          resizedPicture(
            blendedPicture(FULL_SIZE, FULL_SIZE, blend),
            INPUT.drawn,
          ),
        ),
      )
    },
  )

  it('draws a step with any other blend at the level of the picture', () => {
    const blend = { mode: 'overlay', opacity: 70 } as const
    expect(nodesOf(draw(sharpStep('negate', {}, blend)))).toEqual(
      nodesOf(
        blendedPicture(
          INPUT,
          colourPicture(INPUT, [ColourOperation.Negate]),
          blend,
        ),
      ),
    )
  })

  it('draws threshold at the finest level whose region fits 4,096 px a side, then shrinks it, when zoomed out further than that (decision 33)', () => {
    const asked: number[] = []
    const coarse = recordingPicture(
      'level 2',
      { width: 50, height: 40 },
      { width: 200, height: 160 },
    )
    const context: DrawContext = {
      ...CONTEXT,
      level: 5,
      before(level) {
        asked.push(level)
        return coarse
      },
    }
    const step = sharpStep('threshold', { threshold: 70 })
    const version = versionOf('threshold')
    const input = recordingPicture(
      'level 5',
      { width: 7, height: 5 },
      { width: 200, height: 160 },
    )
    const drawn = version.draw(
      { stepId: step.id, step, version },
      input,
      context,
    )
    expect(asked).toEqual([2])
    const numbers = [ColourOperation.Threshold, 70, 0]
    expect(nodesOf(drawn)).toEqual(
      nodesOf(resizedPicture(colourPicture(coarse, numbers), input.drawn)),
    )
  })

  it.each(UNCHANGED)(
    'leaves the picture as it is for $name, as Sharp does',
    ({ op, options }) => {
      const step = sharpStep(op, options)
      expect(versionOf(op).accepts?.(step)).toBe(true)
      expect(draw(step)).toBe(INPUT)
    },
  )

  it.each(TURNED_DOWN)(
    'turns down $name, so the server draws it (decision 31)',
    ({ op, options }) => {
      expect(versionOf(op).accepts?.(sharpStep(op, options))).toBe(false)
    },
  )

  it('refuses to draw a step it turns down', () => {
    expect(() => draw(sharpStep('negate', { alpha: true }))).toThrow(
      RenderPlanError,
    )
  })

  it('refuses a step of another operation', () => {
    const version = versionOf('negate')
    const step = sharpStep('greyscale', {})
    expect(version.accepts?.(step)).toBe(false)
    expect(() =>
      version.draw({ stepId: step.id, step, version }, INPUT, CONTEXT),
    ).toThrow(RenderPlanError)
  })

  it('blends the result over the picture as it was when the step has a blend, as the server does', () => {
    for (const blend of [
      { mode: 'screen', opacity: 60 },
      { mode: 'normal', opacity: 40 },
    ] as const) {
      const drawn = draw(sharpStep('negate', {}, blend))
      const expected = blendedPicture(
        INPUT,
        colourPicture(INPUT, [ColourOperation.Negate]),
        blend,
      )
      expect(nodesOf(drawn)).toEqual(nodesOf(expected))
    }
  })

  it('leaves the result as it is for the default blend, normal at 100, as the server does', () => {
    const drawn = draw(
      sharpStep('negate', {}, { mode: 'normal', opacity: 100 }),
    )
    expect(nodesOf(drawn)).toEqual(
      nodesOf(colourPicture(INPUT, [ColourOperation.Negate])),
    )
  })

  it('blends a step that leaves the picture as it is too', () => {
    const blend = { mode: 'multiply', opacity: 50 } as const
    const drawn = draw(sharpStep('greyscale', { enabled: false }, blend))
    expect(nodesOf(drawn)).toEqual(nodesOf(blendedPicture(INPUT, INPUT, blend)))
  })
})
